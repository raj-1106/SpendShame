import assert from "node:assert/strict";
import { encodeAbiParameters, encodeEventTopics, keccak256, type Hex, type Log } from "viem";
import { decide, matchPaid } from "./decide.ts";
import { vaultAbi } from "../scripts/lib/vault.ts";

const me = "0xAbC0000000000000000000000000000000000001";
const base = {
  payment: { merchant: me.toLowerCase(), memo: "0x11" },
  me,
  expectedMemo: "0x11",
  price: 40n,
  transferred: 40n,
  redeemed: false,
};

assert.deepEqual(decide(base), { ok: true });
assert.equal(decide({ ...base, payment: { ...base.payment, merchant: "0xdead" } }).ok, false);
assert.equal(decide({ ...base, payment: { ...base.payment, memo: "0x22" } }).ok, false);
assert.equal(decide({ ...base, redeemed: true }).ok, false);
assert.equal(decide({ ...base, transferred: 39n }).ok, false);
const zero = decide({ ...base, transferred: 0n });
assert.equal(zero.ok, false);
assert.match((zero as { reason: string }).reason, /amount moved does not match price/);

// matchPaid: hand-built vault logs
const vault = "0x00000000000000000000000000000000000000Aa" as const;
const nonce = "ab".repeat(32);
const paidLog = (address: string, paymentId: bigint, memo: Hex) => ({
  address,
  topics: encodeEventTopics({ abi: vaultAbi, eventName: "Paid", args: { paymentId, agent: me.toLowerCase() as Hex, merchant: me.toLowerCase() as Hex } }),
  data: encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [`0x${"00".repeat(32)}`, memo]),
  blockNumber: 1n, blockHash: "0x", transactionHash: "0x", transactionIndex: 0, logIndex: 0, removed: false,
}) as unknown as Log;
const good = keccak256(`0x${nonce}`);
const ok = matchPaid([paidLog(vault, 7n, good)], vault, 7n, nonce);
assert.deepEqual(ok, { ok: true, memo: good });
const bad = matchPaid([paidLog(vault, 7n, good)], vault, 7n, "cd".repeat(32));
assert.deepEqual(bad, { ok: false, reason: "memo does not match the nonce" });
const other = matchPaid([paidLog(me, 7n, good)], vault, 7n, nonce);
assert.deepEqual(other, { ok: false, reason: "no matching Paid event in that tx" });
const diffId = matchPaid([paidLog(vault, 8n, good)], vault, 7n, nonce);
assert.deepEqual(diffId, { ok: false, reason: "no matching Paid event in that tx" });
console.log("decide: all cases pass");
