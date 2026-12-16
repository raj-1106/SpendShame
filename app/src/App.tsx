import { useState } from "react";
import { parseUnits, formatUnits, type Address, type Hex } from "viem";
import { connect, decrypt, vaultAbi, CUSDC, DEFAULT_VAULT, type Session } from "./chain.ts";

const fmt = (v: bigint) => formatUnits(v, 6);
const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";

function Company() {
  const [s, setS] = useState<Session>();
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [agent, setAgent] = useState("");
  const [cap, setCap] = useState("100");
  const [days, setDays] = useState("7");
  const [fund, setFund] = useState("100");
  const [log, setLog] = useState<string[]>([]);
  const [info, setInfo] = useState<string>("");
  const [rows, setRows] = useState<{ id: bigint; agent: Address; merchant: Address; t: string }[]>([]);
  const say = (m: string) => setLog((l) => [m, ...l].slice(0, 12));
  const run = (name: string, f: () => Promise<unknown>) => async () => {
    try {
      say(`${name}...`);
      await f();
      say(`${name}: done`);
    } catch (e) {
      say(`${name}: ${(e as Error).message.split("\n")[0]}`);
    }
  };
  const need = () => {
    if (!s) throw new Error("connect first");
    return s;
  };
  const send = async (fn: "setAgent" | "revokeAgent", args: unknown[]) => {
    const c = need();
    const hash = await c.walletClient.writeContract({ address: vault, abi: vaultAbi, functionName: fn, args } as never);
    await c.publicClient.waitForTransactionReceipt({ hash });
    say(`${fn} tx ${hash}`);
  };

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 760, margin: "2rem auto", padding: "0 1rem" }}>
      <h1>SpendShame: company console</h1>
      <p>Confidential agent spend limits on BSC testnet (97). Caps and amounts never appear in cleartext on chain.</p>
      {!s ? (
        <button onClick={run("connect", async () => setS(await connect()))}>Connect wallet</button>
      ) : (
        <p>Connected: {s.account}</p>
      )}
      <label>
        Vault <input style={{ width: "28em" }} value={vault} onChange={(e) => setVault(e.target.value as Address)} />
      </label>

      <h2>Fund vault</h2>
      <input value={fund} onChange={(e) => setFund(e.target.value)} /> cUSDCMock{" "}
      <button
        onClick={run("fund", async () => {
          const r = await need().sdk.createToken(CUSDC).confidentialTransfer(vault, parseUnits(fund, 6));
          say(`fund tx ${(r as { txHash?: string }).txHash ?? ""}`);
        })}
      >
        Send
      </button>

      <h2>Set agent cap</h2>
      <div>
        <input placeholder="agent address" style={{ width: "28em" }} value={agent} onChange={(e) => setAgent(e.target.value)} />
      </div>
      <input value={cap} onChange={(e) => setCap(e.target.value)} /> cap, <input style={{ width: "3em" }} value={days} onChange={(e) => setDays(e.target.value)} /> days{" "}
      <button
        onClick={run("setAgent", async () => {
          const c = need();
          const enc = await c.sdk.encrypt({
            values: [{ type: "euint64", value: parseUnits(cap, 6) }],
            contractAddress: vault,
            userAddress: c.account,
          });
          const until = Math.floor(Date.now() / 1000) + Number(days) * 86400;
          await send("setAgent", [agent, enc.encryptedValues[0], enc.inputProof, until]);
        })}
      >
        Set cap (replaces remaining)
      </button>{" "}
      <button onClick={run("revoke", () => send("revokeAgent", [agent]))}>Revoke</button>

      <h2>Agent status</h2>
      <button
        onClick={run("read agent", async () => {
          const c = need();
          const [until, active, rem] = await c.publicClient.readContract({
            address: vault, abi: vaultAbi, functionName: "agentInfo", args: [agent as Address],
          });
          const remaining = rem === ZERO ? "none" : fmt(await decrypt(c, rem as Hex, vault));
          setInfo(`active: ${active} | expires: ${new Date(Number(until) * 1000).toLocaleString()} | remaining: ${remaining}`);
        })}
      >
        Read + decrypt remaining
      </button>
      <p>{info}</p>

      <h2>Payments by agent</h2>
      <button
        onClick={run("payments", async () => {
          const c = need();
          const ids = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "paymentsBy", args: [agent as Address] });
          const out: typeof rows = [];
          for (const id of ids) {
            const p = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [id] });
            out.push({ id, agent: p.agent, merchant: p.merchant, t: fmt(await decrypt(c, p.transferred as Hex, vault)) });
          }
          setRows(out);
        })}
      >
        Load + decrypt
      </button>
      <table>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r.id)}>
              <td>#{String(r.id)}</td>
              <td>{r.merchant}</td>
              <td>{r.t === "0" ? "REFUSED (0 moved)" : `paid ${r.t}`}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Log</h2>
      <pre style={{ whiteSpace: "pre-wrap" }}>{log.join("\n")}</pre>
    </main>
  );
}

import { Merchant } from "./Merchant.tsx";
import { Receipt } from "./Receipt.tsx";
import { Stranger } from "./Stranger.tsx";

const pages = { company: Company, merchant: Merchant, receipts: Receipt, stranger: Stranger } as const;

export function App() {
  const [page, setPage] = useState<keyof typeof pages>((location.hash.slice(1) as keyof typeof pages) in pages ? (location.hash.slice(1) as keyof typeof pages) : "company");
  const go = (p: keyof typeof pages) => { location.hash = p; setPage(p); };
  const Page = pages[page];
  return (
    <div style={{ fontFamily: "system-ui", maxWidth: 820, margin: "1.5rem auto", padding: "0 1rem" }}>
      <nav style={{ display: "flex", gap: 12 }}>
        {(Object.keys(pages) as (keyof typeof pages)[]).map((p) => (
          <button key={p} onClick={() => go(p)} disabled={p === page}>{p}</button>
        ))}
      </nav>
      <Page />
    </div>
  );
}
