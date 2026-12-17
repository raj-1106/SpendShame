import type { Address, Hex } from "viem";
import { makeSdk, need } from "../scripts/lib/sdk.ts";
import { vaultAbi } from "../scripts/lib/vault.ts";
import { decide, type Decision } from "./decide.ts";

export const VAULT = need("SPEND_VAULT") as Address;
export const m = makeSdk(need("MERCHANT_PRIVATE_KEY") as Hex);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Decrypt the transferred handle; ACL/relayer may lag the tx, so retry until the timeout. */
async function decryptPolling(handle: Hex, everyMs = 2000, timeoutMs = 60_000): Promise<bigint> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      const out = await m.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: VAULT }]);
      return BigInt(out[handle] as bigint);
    } catch (e) {
      if (Date.now() + everyMs > end) throw e;
      await sleep(everyMs);
    }
  }
}

/** Deliver only a fresh payment to this merchant, with the expected memo, for exactly the price. */
export async function checkPayment(
  paymentId: bigint,
  price: bigint,
  expectedMemo: Hex,
  redeemed: boolean,
): Promise<Decision> {
  const p = await m.publicClient.readContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "payment",
    args: [paymentId],
  });
  const transferred = await decryptPolling(p.transferred as Hex);
  return decide({ payment: p, me: m.account.address, expectedMemo, price, transferred, redeemed });
}
