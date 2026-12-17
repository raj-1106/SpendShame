// Scripted agent loop: GET -> 402 -> pay through the vault -> retry with PAYMENT-SIGNATURE.
// Sends transactions on chain 97 when run. No LLM; `choose` is the hook for one later.
import { keccak256, type Address, type Hex } from "viem";
import { need } from "../scripts/lib/sdk.ts";
import { pay } from "./agent.ts";

export type Item = { url: string; price: bigint };
export type Result = { url: string; status: "delivered" | "refused" | "skipped" | "error"; detail?: string };

const choose = (items: Item[]): Item[] => items;

export async function run(items: Item[]): Promise<Result[]> {
  const results: Result[] = [];
  const refused = new Set<string>(); // payTo addresses that already refused us once
  for (const item of choose(items)) {
    try {
      const first = await fetch(item.url);
      if (first.status !== 402) throw new Error(`expected 402, got ${first.status}`);
      const header = first.headers.get("PAYMENT-REQUIRED");
      const req = header ? JSON.parse(Buffer.from(header, "base64").toString()) : await first.json();
      const a = req.accepts[0];
      if (refused.has(a.payTo.toLowerCase())) { results.push({ url: item.url, status: "skipped", detail: "merchant refused earlier" }); continue; }
      if (BigInt(a.amount) !== item.price) throw new Error(`merchant asks ${a.amount}, expected ${item.price}`);

      if (a.network !== "eip155:97" || String(a.vault).toLowerCase() !== need("SPEND_VAULT").toLowerCase())
        throw new Error("merchant asks to pay a different network or vault");

      const p = await pay(a.payTo as Address, item.price, keccak256(`0x${a.nonce}` as Hex));
      if (p.transferred === 0n) refused.add(a.payTo.toLowerCase()); // over cap: the server will refuse too
      const sig = Buffer.from(JSON.stringify({ paymentId: p.paymentId.toString(), txHash: p.hash, nonce: a.nonce })).toString("base64");
      let second = await fetch(item.url, { headers: { "PAYMENT-SIGNATURE": sig } });
      for (let i = 0; i < 3 && second.status === 409; i++) { // in progress: wait and retry the redemption
        await new Promise((r) => setTimeout(r, 1000));
        second = await fetch(item.url, { headers: { "PAYMENT-SIGNATURE": sig } });
      }
      if (second.status === 200) {
        results.push({ url: item.url, status: "delivered" });
      } else if (second.status === 409) {
        results.push({ url: item.url, status: "error", detail: (await second.json()).error }); // in progress, not a refusal
      } else {
        refused.add(a.payTo.toLowerCase());
        results.push({ url: item.url, status: "refused", detail: (await second.json()).error });
      }
    } catch (e) {
      results.push({ url: item.url, status: "error", detail: (e as Error).message });
    }
  }
  return results;
}
