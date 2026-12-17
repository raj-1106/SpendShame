// Nonce gating of the 402 server. No chain: the RPC points at a closed port, so any chain lookup fails.
// Run from a directory with no .env: sdk.ts calls process.loadEnvFile() from the cwd (it does not override
// variables already set, so the throwaway values below win, but a stray .env could add other settings).
import assert from "node:assert/strict";
Object.assign(process.env, {
  BSC_TESTNET_RPC_URL: "http://127.0.0.1:1", MERCHANT_PRIVATE_KEY: "0x" + "11".repeat(32),
  SPEND_VAULT: "0x" + "01".repeat(20), CUSDC_MOCK: "0x" + "02".repeat(20),
});
const { start } = await import("./server.ts");

const PORT = 4029;
const url = (p: string) => `http://localhost:${PORT}${p}`;
const sig = (nonce: string, paymentId = "1") =>
  Buffer.from(JSON.stringify({ paymentId, txHash: `0x${"11".repeat(32)}`, nonce })).toString("base64");
const redeem = async (p: string, nonce: string, paymentId = "1") =>
  (await fetch(url(p), { headers: { "PAYMENT-SIGNATURE": sig(nonce, paymentId) } })).json();
const issue = async (p = "/resource") => (await (await fetch(url(p))).json()).accepts[0].nonce as string;

const server = await start(PORT);
try {
  const nonce = await issue();

  // Someone who never got a 402 (a watcher of Paid events) has no outstanding nonce.
  assert.match((await redeem("/resource", "ab".repeat(32))).error, /nonce is not outstanding/);
  // A real nonce is bound to the resource it was issued for.
  assert.match((await redeem("/premium", nonce)).error, /nonce is not outstanding/);
  // A failed lookup (RPC down) is not a ruling: the nonce stays usable, so the retry reaches the chain lookup again.
  assert.match((await redeem("/resource", nonce)).error, /could not verify/);
  assert.match((await redeem("/resource", nonce)).error, /could not verify/);

  // The same nonce twice at once: the second caller gets 409, not a refusal.
  const [n1, n2] = [await issue(), await issue()];
  const first = redeem("/resource", n1, "7");
  await new Promise((r) => setTimeout(r, 50));
  const second = await fetch(url("/resource"), { headers: { "PAYMENT-SIGNATURE": sig(n1, "7") } });
  assert.equal(second.status, 409);
  assert.match((await second.json()).error, /in progress/);
  assert.match((await first).error, /could not verify/);

  // The lock is per nonce: an attacker with their own nonce and the victim's public paymentId cannot block the victim.
  const attack = fetch(url("/resource"), { headers: { "PAYMENT-SIGNATURE": sig(n2, "9") } });
  await new Promise((r) => setTimeout(r, 50));
  const victim = await fetch(url("/resource"), { headers: { "PAYMENT-SIGNATURE": sig(n1, "9") } });
  assert.notEqual(victim.status, 409);
  assert.match((await victim.json()).error, /could not verify/);
  const attacked = await attack;
  assert.notEqual(attacked.status, 409);
  assert.doesNotMatch((await attacked.json()).error, /already redeemed/);
  // Neither failed attempt burned paymentId 9 or consumed a nonce: both nonces still reach the chain lookup.
  assert.match((await redeem("/resource", n1, "9")).error, /could not verify/);
  assert.match((await redeem("/resource", n2, "9")).error, /could not verify/);

  // A flood of unauthenticated GETs fills the table: new sales get 503 and no live nonce is evicted.
  let status = 402;
  for (let i = 0; i < 1100 && status === 402; i++) status = (await fetch(url("/resource"))).status;
  assert.equal(status, 503);
  assert.match((await redeem("/resource", nonce)).error, /could not verify/); // the oldest nonce is still there
  console.log("server: nonce gating passes");
} finally {
  server.close();
}
