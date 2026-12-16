import { useState } from "react";
import { type Address, type Hex } from "viem";
import { publicClient, vaultAbi, DEFAULT_VAULT } from "./chain.ts";

type Row = { id: number; agent: Address; merchant: Address; block: bigint; memo: Hex };

export function Receipt() {
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState("");
  const load = async () => {
    setMsg("loading...");
    const out: Row[] = [];
    for (let id = 0; id < 100; id++) {
      try {
        const p = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [BigInt(id)] });
        out.push({ id, agent: p.agent, merchant: p.merchant, block: BigInt(p.blockNumber), memo: p.memo as Hex });
      } catch {
        break; // past the last payment
      }
    }
    setRows(out);
    setMsg(`${out.length} payment(s)`);
  };
  return (
    <section>
      <h1>Public receipts</h1>
      <p>Anyone can see that payments happened: who, to whom, when, and an order hash. No amounts, no caps, no balances.</p>
      <p>
        <label>Vault <input style={{ width: "28em" }} value={vault} onChange={(e) => setVault(e.target.value as Address)} /></label>{" "}
        <button onClick={load}>Load</button> {msg}
      </p>
      <table>
        <thead><tr><th>#</th><th>agent</th><th>merchant</th><th>block</th><th>memo hash</th><th>amount</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.id}</td>
              <td>{r.agent.slice(0, 8)}…</td>
              <td>{r.merchant.slice(0, 8)}…</td>
              <td>{String(r.block)}</td>
              <td>{r.memo.slice(0, 12)}…</td>
              <td>🔒 encrypted</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
