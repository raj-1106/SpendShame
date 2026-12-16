import { decodeEventLog, type Address, type Hex } from "viem";
import { makeSdk, need } from "../scripts/lib/sdk.ts";
import { vaultAbi } from "../scripts/lib/vault.ts";

const VAULT = need("SPEND_VAULT") as Address;
const a = makeSdk(need("AGENT_PRIVATE_KEY") as Hex);

async function decrypt(handle: Hex): Promise<bigint> {
  const out = await a.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: VAULT }]);
  return BigInt(out[handle] as bigint);
}

export async function pay(merchant: Address, amount: bigint, memo: Hex) {
  const enc = await a.sdk.encrypt({
    values: [{ type: "euint64", value: amount }],
    contractAddress: VAULT,
    userAddress: a.account.address,
  });
  const hash = await a.walletClient.writeContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "pay",
    args: [merchant, enc.encryptedValues[0] as Hex, enc.inputProof, memo],
  });
  const receipt = await a.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`pay reverted: ${hash}`);
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== VAULT.toLowerCase()) continue;
    const ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
    if (ev.eventName === "Paid") {
      return { hash, paymentId: ev.args.paymentId, transferred: await decrypt(ev.args.transferred as Hex) };
    }
  }
  throw new Error(`no Paid event in ${hash}`);
}

export async function myRemaining(): Promise<bigint> {
  const [, , remaining] = await a.publicClient.readContract({
    address: VAULT,
    abi: vaultAbi,
    functionName: "agentInfo",
    args: [a.account.address],
  });
  return decrypt(remaining as Hex);
}
