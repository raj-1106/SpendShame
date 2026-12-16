import type { Address, Hex } from "viem";
import { makeSdk, need } from "../scripts/lib/sdk.ts";
import { vaultAbi } from "../scripts/lib/vault.ts";

const VAULT = need("SPEND_VAULT") as Address;
const m = makeSdk(need("MERCHANT_PRIVATE_KEY") as Hex);

/** Deliver only if the amount received for this payment equals the price. */
export async function checkPayment(paymentId: bigint, price: bigint): Promise<"deliver" | "refuse"> {
  const p = await m.publicClient.readContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "payment",
    args: [paymentId],
  });
  if (p.merchant.toLowerCase() !== m.account.address.toLowerCase()) return "refuse";
  const handle = p.transferred as Hex;
  const out = await m.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: VAULT }]);
  return BigInt(out[handle] as bigint) === price ? "deliver" : "refuse";
}
