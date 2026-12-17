// x402-style custom scheme ("confidential-exact"), not the standard x402 `exact` scheme.
// `exact` needs a facilitator to settle a signed authorization (EIP-3009 transferWithAuthorization,
// or an ERC-20 allowance / Permit2). cUSDCMock is an ERC-7984 confidential token with none of those,
// so a facilitator cannot settle for us. Instead the agent pays through the vault, and this server
// verifies the on-chain receipt, decrypts the amount moved, and delivers only on an exact match.
//
// The issued nonces and the redeemed set live in memory: a restart forgets them.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import type { Address, Hex } from "viem";
import { need } from "../scripts/lib/sdk.ts";
import { VAULT, m, checkPayment } from "./merchant.ts";
import { matchPaid } from "./decide.ts";

const ASSET = need("CUSDC_MOCK") as Address;
const PRICES: Record<string, bigint> = { "/resource": 1_000_000n, "/premium": 2_000_000n }; // token units (6 dp)

type Issued = { path: string; at: number };
const NONCE_TTL_MS = 10 * 60_000;
const NONCE_MAX = 1000;
const outstanding = new Map<string, Issued>(); // nonce (hex) -> resource path and issue time
const inflight = new Set<string>(); // nonces being checked right now (keyed by nonce: paymentIds are public)
const burned = new Set<bigint>(); // paymentIds already ruled on

const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
};

function parseSignature(raw: string): { paymentId: bigint; txHash: Hex; nonce: string } | null {
  try {
    const j = JSON.parse(Buffer.from(raw, "base64").toString());
    if (typeof j.paymentId !== "string" || !/^\d{1,40}$/.test(j.paymentId)) return null;
    if (typeof j.txHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(j.txHash)) return null;
    if (typeof j.nonce !== "string" || !/^[0-9a-f]{64}$/.test(j.nonce)) return null;
    return { paymentId: BigInt(j.paymentId), txHash: j.txHash as Hex, nonce: j.nonce };
  } catch {
    return null;
  }
}

export async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  const price = PRICES[path];
  if (req.method !== "GET" || price === undefined) return send(res, 404, { error: "not found" });

  const sig = req.headers["payment-signature"];
  if (typeof sig !== "string") {
    const nonce = randomBytes(32).toString("hex");
    const now = Date.now();
    for (const [k, v] of outstanding) if (now - v.at > NONCE_TTL_MS) outstanding.delete(k); // full pass: restored nonces break the order
    // Never evict a live nonce: its memo may already be paid on chain. Refuse new sales until entries expire.
    if (outstanding.size >= NONCE_MAX) return send(res, 503, { error: "busy, retry later" });
    outstanding.set(nonce, { path, at: now });
    const body = {
      x402Version: 2,
      accepts: [{
        scheme: "confidential-exact", network: "eip155:97", asset: ASSET, payTo: m.account.address,
        vault: VAULT, amount: price.toString(), resource: path, nonce,
      }],
    };
    return send(res, 402, body, { "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(body)).toString("base64") });
  }

  const parsed = parseSignature(sig);
  if (!parsed) return send(res, 400, { error: "malformed PAYMENT-SIGNATURE" });
  const { paymentId, txHash, nonce } = parsed;

  // Front-running: Paid events (paymentId, txHash, memo) are public, so anyone could submit them first and
  // take the delivery. The nonce is never on chain (only keccak256(nonce) as the memo), so requiring it
  // proves the caller is the requester the 402 was issued to.
  // Claim the nonce before any await so concurrent replays cannot slip through. inflight is keyed by nonce, not
  // paymentId: a public paymentId must not let a stranger hold the lock for someone else's payment.
  if (inflight.has(nonce)) return send(res, 409, { error: "payment in progress, retry" });
  const issued = outstanding.get(nonce);
  const expired = !!issued && Date.now() - issued.at > NONCE_TTL_MS;
  if (!issued || issued.path !== path || expired) {
    if (expired) outstanding.delete(nonce);
    return send(res, 402, { error: "nonce is not outstanding for this resource" });
  }
  outstanding.delete(nonce);
  inflight.add(nonce);
  let checked = false; // true once decide() ruled on it
  try {
    const rc = await m.publicClient.getTransactionReceipt({ hash: txHash });
    if (rc.status !== "success") return send(res, 402, { error: "no matching Paid event in that tx" });
    const p = matchPaid(rc.logs, VAULT, paymentId, nonce);
    if (!p.ok) return send(res, 402, { error: p.reason });
    const memo = p.memo;
    // The memo binds paymentId to this one nonce, so only one request can reach here for a paymentId. The check
    // stays synchronous with the start of checkPayment (no await between), and the burn happens in finally.
    if (burned.has(paymentId)) return send(res, 402, { error: "refused: payment already redeemed" });

    const d = await checkPayment(paymentId, price, memo, false);
    checked = true;
    if (!d.ok) return send(res, 402, { error: d.reason });
    return send(res, 200, { resource: path, data: `paid content for ${path}` });
  } catch {
    return send(res, 402, { error: "could not verify payment, retry" });
  } finally {
    // Burn only after a real ruling (delivered or refused). A failed lookup, bogus tx or timeout
    // releases the id and the nonce, otherwise anyone could burn someone else's paymentId with a bad txHash.
    inflight.delete(nonce);
    if (checked) burned.add(paymentId); else outstanding.set(nonce, issued);
  }
}

export function start(port: number) {
  return new Promise<ReturnType<typeof createServer>>((resolve) => {
    const s = createServer((req, res) => void handler(req, res));
    s.listen(port, "127.0.0.1", () => resolve(s));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MERCHANT_PORT ?? 4020);
  await start(port);
  console.log(`merchant listening on :${port}`);
}
