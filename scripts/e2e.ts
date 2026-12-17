// Kill-switch loop on chain 97: setAgent -> pay under cap -> pay over cap (0, no revert) -> merchant refuses.
// Plus: a stranger cannot decrypt the payment. Sends 7 transactions. Prints every tx hash.
import { generatePrivateKey } from "viem/accounts";
import { keccak256, parseAbi, toHex, type Address, type Hex } from "viem";
import { makeSdk, need } from "./lib/sdk.ts";
import { vaultAbi } from "./lib/vault.ts";
import { pay, myRemaining } from "../agent/agent.ts";
import { checkPayment } from "../merchant/merchant.ts";

const VAULT = need("SPEND_VAULT") as Address;
const CUSDC = need("CUSDC_MOCK") as Address;
const company = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);
const agentAddr = makeSdk(need("AGENT_PRIVATE_KEY") as Hex).account.address;
const merchantAddr = makeSdk(need("MERCHANT_PRIVATE_KEY") as Hex).account.address;
const U = 1_000_000n; // 1 USDC in token units
const [CAP, PRICE1, PRICE2] = [100n * U, 40n * U, 80n * U];
const memo = (orderId: string): Hex => keccak256(toHex(orderId)); // memo must be a hash, never cleartext
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) process.exitCode = 1;
};

async function main() {
  // 1. company sets the encrypted cap
  const until = Number((await company.publicClient.getBlock()).timestamp) + 7 * 86400;
  const enc = await company.sdk.encrypt({
    values: [{ type: "euint64", value: CAP }],
    contractAddress: VAULT,
    userAddress: company.account.address,
  });
  const setTx = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "setAgent",
    args: [agentAddr, enc.encryptedValues[0] as Hex, enc.inputProof, until],
  });
  const setRc = await company.publicClient.waitForTransactionReceipt({ hash: setTx });
  console.log("1 setAgent tx:", setTx);
  check("1 setAgent succeeded", setRc.status === "success");
  check("1 agent decrypts its cap", (await myRemaining()) === CAP);

  // 1b. recipient allowlist: owner allows the merchant; an unlisted address is refused before any FHE work
  const allowTx = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "allowRecipient", args: [agentAddr, merchantAddr],
  });
  console.log("1b allowRecipient tx:", allowTx);
  check("1b allowRecipient succeeded", (await company.publicClient.waitForTransactionReceipt({ hash: allowTx })).status === "success");
  let unlistedRejected = false;
  try { await pay(company.account.address, PRICE1, memo("blocked")); } catch { unlistedRejected = true; }
  check("1b pay to an unlisted recipient is rejected", unlistedRejected);

  // 2. pay under the cap
  const p1 = await pay(merchantAddr, PRICE1, memo("order-1"));
  console.log("2 pay(40) tx:", p1.hash, "paymentId", p1.paymentId);
  check("2 agent saw transferred == 40", p1.transferred === PRICE1);
  check("2 merchant decrypts t == price -> deliver", (await checkPayment(p1.paymentId, PRICE1)) === "deliver");
  check("2 remaining == 60", (await myRemaining()) === CAP - PRICE1);

  // 3. pay over the remaining cap: tx must succeed and move 0
  const p2 = await pay(merchantAddr, PRICE2, memo("order-2"));
  console.log("3 pay(80) tx:", p2.hash, "paymentId", p2.paymentId);
  check("3 over-cap tx did not revert", true); // pay() throws on status != success

  // 4. merchant and agent both see 0
  check("4 merchant refuses delivery", (await checkPayment(p2.paymentId, PRICE2)) === "refuse");
  check("4 agent sees transferred == 0", p2.transferred === 0n);
  check("4 remaining unchanged (60)", (await myRemaining()) === CAP - PRICE1);

  // stranger: fresh key, no ACL on t
  const stranger = makeSdk(generatePrivateKey());
  const pm = await stranger.publicClient.readContract({
    address: VAULT, abi: vaultAbi, functionName: "payment", args: [p1.paymentId],
  });
  let blocked = false;
  try {
    await stranger.sdk.decryption.decryptValues([{ encryptedValue: pm.transferred as Hex, contractAddress: VAULT }]);
  } catch (e) {
    blocked = true;
    console.log("stranger error:", (e as Error).message.split("\n")[0]);
  }
  check("stranger cannot decrypt t", blocked);

  // 5. vault balance: owner re-grants the (new) balance handle, then decrypts it
  const abTx = await company.walletClient.writeContract({ address: VAULT, abi: vaultAbi, functionName: "allowOwnerBalance" });
  await company.publicClient.waitForTransactionReceipt({ hash: abTx });
  console.log("5 allowOwnerBalance tx:", abTx);
  const balHandle = (await company.publicClient.readContract({
    address: CUSDC, abi: parseAbi(["function confidentialBalanceOf(address) view returns (bytes32)"]),
    functionName: "confidentialBalanceOf", args: [VAULT],
  })) as Hex;
  const vaultBal = BigInt((await company.sdk.decryption.decryptValues([{ encryptedValue: balHandle, contractAddress: CUSDC }]))[balHandle] as bigint);
  console.log("5 vault balance (units):", vaultBal);
  check("5 owner decrypts vault balance", vaultBal > 0n);

  // 6. underfunded vault: cap far above the balance, pay more than the balance -> t == 0, remaining unchanged
  const big = 5000n * U;
  const enc2 = await company.sdk.encrypt({ values: [{ type: "euint64", value: big }], contractAddress: VAULT, userAddress: company.account.address });
  const set2 = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "setAgent",
    args: [agentAddr, enc2.encryptedValues[0] as Hex, enc2.inputProof, until],
  });
  await company.publicClient.waitForTransactionReceipt({ hash: set2 });
  console.log("6 setAgent(5000) tx:", set2);
  const over = vaultBal + 100n * U;
  const p3 = await pay(merchantAddr, over, memo("order-3"));
  console.log("6 pay(> vault balance) tx:", p3.hash, "paymentId", p3.paymentId);
  check("6 underfunded: transferred == 0, no revert", p3.transferred === 0n);
  check("6 underfunded: remaining unchanged (5000)", (await myRemaining()) === big);
  check("6 merchant refuses", (await checkPayment(p3.paymentId, over)) === "refuse");
}

await main();
