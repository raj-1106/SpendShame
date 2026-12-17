import { keccak256, parseEventLogs, type Hex, type Log } from "viem";
import { vaultAbi } from "../scripts/lib/vault.ts";

export type Decision = { ok: true } | { ok: false; reason: string };

/** Find the vault's Paid log for paymentId and require its memo to be keccak256(nonce). */
export function matchPaid(
  logs: Log[], vault: string, paymentId: bigint, nonce: string,
): { ok: true; memo: Hex } | { ok: false; reason: string } {
  const ev = parseEventLogs({ abi: vaultAbi, eventName: "Paid", logs })
    .find((l) => l.address.toLowerCase() === vault.toLowerCase() && l.args.paymentId === paymentId);
  if (!ev) return { ok: false, reason: "no matching Paid event in that tx" };
  const memo = keccak256(`0x${nonce}`);
  if ((ev.args.memo as string).toLowerCase() !== memo) return { ok: false, reason: "memo does not match the nonce" };
  return { ok: true, memo };
}

/** Pure delivery decision: deliver only a fresh payment to me, with my memo, for exactly the price. */
export function decide(i: {
  payment: { merchant: string; memo: string };
  me: string;
  expectedMemo: string;
  price: bigint;
  transferred: bigint;
  redeemed: boolean;
}): Decision {
  if (i.payment.merchant.toLowerCase() !== i.me.toLowerCase()) return { ok: false, reason: "refused: payment is not to this merchant" };
  if (i.payment.memo.toLowerCase() !== i.expectedMemo.toLowerCase()) return { ok: false, reason: "refused: memo does not match the order" };
  if (i.redeemed) return { ok: false, reason: "refused: payment already redeemed" };
  if (i.transferred !== i.price) return { ok: false, reason: "refused: amount moved does not match price" };
  return { ok: true };
}
