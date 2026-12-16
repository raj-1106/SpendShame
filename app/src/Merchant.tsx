import { useState } from "react";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";
import { connect, decrypt, vaultAbi, DEFAULT_VAULT, type Session } from "./chain.ts";

type Row = { id: bigint; agent: Address; memo: Hex; t: bigint };

export function Merchant() {
  const [s, setS] = useState<Session>();
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [price, setPrice] = useState("40");
  const [rows, setRows] = useState<Row[]>([]);
  const [msg, setMsg] = useState("");
  const go = async (f: () => Promise<void>) => {
    try { setMsg("working..."); await f(); setMsg(""); } catch (e) { setMsg((e as Error).message.split("\n")[0]); }
  };
  const load = (c: Session) => async () => {
    const ids = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "paymentsOf", args: [c.account] });
    const out: Row[] = [];
    for (const id of ids) {
      const p = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [id] });
      out.push({ id, agent: p.agent, memo: p.memo as Hex, t: await decrypt(c, p.transferred as Hex, vault) });
    }
    setRows(out);
  };
  const want = parseUnits(price || "0", 6);

  return (
    <section>
      <h1>Merchant</h1>
      <p>Decrypts what you actually received and tells you whether to deliver. You never see the agent's cap or remaining budget.</p>
      {!s ? <button onClick={() => go(async () => setS(await connect()))}>Connect merchant wallet</button> : <p>Merchant: {s.account}</p>}
      <p>
        <label>Vault <input style={{ width: "28em" }} value={vault} onChange={(e) => setVault(e.target.value as Address)} /></label>
      </p>
      <p>
        Price of the order <input style={{ width: "6em" }} value={price} onChange={(e) => setPrice(e.target.value)} /> cUSDC{" "}
        <button disabled={!s} onClick={() => s && go(load(s))}>Load + decrypt my payments</button>
      </p>
      <table>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r.id)}>
              <td>#{String(r.id)}</td>
              <td>received {formatUnits(r.t, 6)}</td>
              <td style={{ fontWeight: 700, color: r.t === want ? "green" : "crimson" }}>
                {r.t === want ? "PAID IN FULL: deliver" : r.t === 0n ? "REFUSED: nothing received, do not deliver" : "SHORT: do not deliver"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{msg}</p>
    </section>
  );
}
