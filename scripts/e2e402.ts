// 402 flow on chain 97: correct price delivers, over-cap moves 0 and is refused, replay is refused,
// wrong memo is refused. NOT a dry run: sends 8 transactions on chain 97 (setAgent, allowRecipient, three
// clearFreeze and three pays) and needs the .env keys. Like e2e.ts, it sets the agent's cap and allowlist
// as the owner. The over-cap pay in step 2 freezes (agent, merchant); the owner clears it so later steps
// test only what they name, and the pair is left unfrozen.
import { keccak256, toHex, type Hex, type Address } from "viem";
import { makeSdk, need } from "./lib/sdk.ts";
import { vaultAbi } from "./lib/vault.ts";
import { pay } from "../agent/agent.ts";
import { start } from "../merchant/server.ts";

const VAULT = need("SPEND_VAULT") as Address;
const company = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);
const agentAddr = makeSdk(need("AGENT_PRIVATE_KEY") as Hex).account.address;
const merchantAddr = makeSdk(need("MERCHANT_PRIVATE_KEY") as Hex).account.address;
const U = 1_000_000n;
const PRICE = 1n * U; // matches PRICES["/resource"] in merchant/server.ts
const CAP = 3n * U;
const PORT = 4021;
const URL_ = `http://localhost:${PORT}/resource`;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) process.exitCode = 1;
};
const sigOf = (paymentId: bigint, txHash: Hex, nonce: string) =>
  Buffer.from(JSON.stringify({ paymentId: paymentId.toString(), txHash, nonce })).toString("base64");
const challenge = async () => (await (await fetch(URL_)).json()).accepts[0] as { nonce: string; amount: string };
const redeem = (paymentId: bigint, txHash: Hex, nonce: string) =>
  fetch(URL_, { headers: { "PAYMENT-SIGNATURE": sigOf(paymentId, txHash, nonce) } });
const clearFreeze = async () => {
  const tx = await company.walletClient.writeContract({ address: VAULT, abi: vaultAbi, functionName: "clearFreeze", args: [agentAddr, merchantAddr] });
  await company.publicClient.waitForTransactionReceipt({ hash: tx });
};

async function main() {
  const server = await start(PORT);
  try {
    const until = Number((await company.publicClient.getBlock()).timestamp) + 86400;
    const enc = await company.sdk.encrypt({ values: [{ type: "euint64", value: CAP }], contractAddress: VAULT, userAddress: company.account.address });
    const setTx = await company.walletClient.writeContract({
      address: VAULT, abi: vaultAbi, functionName: "setAgent",
      args: [agentAddr, enc.encryptedValues[0] as Hex, enc.inputProof, until],
    });
    await company.publicClient.waitForTransactionReceipt({ hash: setTx });
    const allowTx = await company.walletClient.writeContract({ address: VAULT, abi: vaultAbi, functionName: "allowRecipient", args: [agentAddr, merchantAddr] });
    await company.publicClient.waitForTransactionReceipt({ hash: allowTx });
    await clearFreeze(); // a freeze left by an earlier run would refuse step 1 for the wrong reason

    const none = await fetch(URL_);
    check("0 no payment header -> 402 with PAYMENT-REQUIRED", none.status === 402 && !!none.headers.get("PAYMENT-REQUIRED"));

    // 1. correct price
    const c1 = await challenge();
    const p1 = await pay(merchantAddr, PRICE, keccak256(`0x${c1.nonce}`));
    console.log("1 pay tx:", p1.hash, "paymentId", p1.paymentId);
    check("1 correct price -> 200", (await redeem(p1.paymentId, p1.hash as Hex, c1.nonce)).status === 200);

    // 2. over the remaining cap: moves 0, server refuses
    const c2 = await challenge();
    const p2 = await pay(merchantAddr, 5n * U, keccak256(`0x${c2.nonce}`));
    console.log("2 pay tx:", p2.hash, "paymentId", p2.paymentId);
    check("2 over-cap moved 0", p2.transferred === 0n);
    check("2 over-cap -> 402", (await redeem(p2.paymentId, p2.hash as Hex, c2.nonce)).status === 402);
    await clearFreeze(); // step 2 froze (agent, merchant); clear it so step 4 tests only the memo check

    // 3. replay of (1)
    check("3 replayed paymentId -> 402", (await redeem(p1.paymentId, p1.hash as Hex, c1.nonce)).status === 402);

    // 4. wrong memo
    const c4 = await challenge();
    const p4 = await pay(merchantAddr, PRICE, keccak256(toHex("not-a-nonce")));
    console.log("4 pay tx:", p4.hash, "paymentId", p4.paymentId);
    check("4 pay moved the price (not frozen)", p4.transferred === PRICE);
    check("4 wrong memo -> 402", (await redeem(p4.paymentId, p4.hash as Hex, c4.nonce)).status === 402);
    await clearFreeze(); // leave the pair unfrozen
  } finally {
    server.close();
  }
}

await main();
