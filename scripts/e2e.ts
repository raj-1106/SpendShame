// Kill-switch loop on chain 97: setAgent -> pay under cap -> pay over cap (0, no revert) -> merchant refuses.
// Plus: a stranger cannot decrypt the payment. Sends 14 transactions. Prints every tx hash.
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
  check("2 merchant decrypts t == price -> deliver", (await checkPayment(p1.paymentId, PRICE1, memo("order-1"), false)).ok);
  check("2 remaining == 60", (await myRemaining()) === CAP - PRICE1);

  // 3. pay over the remaining cap: tx must succeed and move 0
  const p2 = await pay(merchantAddr, PRICE2, memo("order-2"));
  console.log("3 pay(80) tx:", p2.hash, "paymentId", p2.paymentId);
  check("3 over-cap tx did not revert", true); // pay() throws on status != success

  // 4. merchant and agent both see 0
  check("4 merchant refuses delivery", !(await checkPayment(p2.paymentId, PRICE2, memo("order-2"), false)).ok);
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
  // step 3 froze (agent, merchant); clear it so this payment moves 0 only because the vault is underfunded
  const clear6 = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "clearFreeze", args: [agentAddr, merchantAddr],
  });
  await company.publicClient.waitForTransactionReceipt({ hash: clear6 });
  console.log("6 clearFreeze tx:", clear6);
  const over = vaultBal + 100n * U;
  if (over > big) throw new Error(`6 setup: over (${over}) exceeds the cap (${big}); it would be over-cap, not underfunded`);
  const p3 = await pay(merchantAddr, over, memo("order-3"));
  console.log("6 pay(> vault balance) tx:", p3.hash, "paymentId", p3.paymentId);
  check("6 underfunded: transferred == 0, no revert", p3.transferred === 0n);
  check("6 underfunded: remaining unchanged (5000)", (await myRemaining()) === big);
  check("6 merchant refuses", !(await checkPayment(p3.paymentId, over, memo("order-3"), false)).ok);

  // 7. freeze: the pair is unfrozen after step 6. Reset the cap, then over-cap -> frozen -> clear -> pays.
  const enc3 = await company.sdk.encrypt({ values: [{ type: "euint64", value: CAP }], contractAddress: VAULT, userAddress: company.account.address });
  const set3 = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "setAgent",
    args: [agentAddr, enc3.encryptedValues[0] as Hex, enc3.inputProof, until],
  });
  await company.publicClient.waitForTransactionReceipt({ hash: set3 });
  console.log("7 setAgent(100) tx:", set3);
  // vaultBal was read after p1 moved out; the pays below (6b and 7d) each need PRICE1
  check("7 vault holds enough for both in-cap payments (6b, 7d)", vaultBal >= 2n * PRICE1);

  // 6b. the underfunded pay did not freeze the pair: an in-cap pay moves the full amount
  const u = await pay(merchantAddr, PRICE1, memo("order-3b"));
  console.log("6b pay(40, after underfunded) tx:", u.hash, "paymentId", u.paymentId);
  check("6b underfunded did not freeze: in-cap payment moves the full amount", u.transferred === PRICE1);

  const f1 = await pay(merchantAddr, CAP + U, memo("order-4"));
  console.log("7a pay(over cap) tx:", f1.hash, "paymentId", f1.paymentId);
  check("7a over-cap payment moves 0, no revert", f1.transferred === 0n);
  const f2 = await pay(merchantAddr, PRICE1, memo("order-5"));
  console.log("7b pay(40, frozen) tx:", f2.hash, "paymentId", f2.paymentId);
  check("7b in-cap payment to the frozen merchant moves 0", f2.transferred === 0n);

  const clear1 = await company.walletClient.writeContract({
    address: VAULT, abi: vaultAbi, functionName: "clearFreeze", args: [agentAddr, merchantAddr],
  });
  check("7c owner clearFreeze succeeded", (await company.publicClient.waitForTransactionReceipt({ hash: clear1 })).status === "success");
  console.log("7c clearFreeze tx:", clear1);
  const f3 = await pay(merchantAddr, PRICE1, memo("order-6"));
  console.log("7d pay(40, cleared) tx:", f3.hash, "paymentId", f3.paymentId);
  check("7d in-cap payment after clearFreeze moves the full amount", f3.transferred === PRICE1);
}

await main();
