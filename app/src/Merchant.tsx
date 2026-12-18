import { useState } from "react";
import { formatUnits, parseUnits, type Address, type Hex } from "viem";
import { connect, decrypt, vaultAbi, DEFAULT_VAULT, type Session } from "./chain.ts";
import { Activity, Btn, PageHeader, Field, addrLink, useActions } from "./ui.tsx";

type Row = { id: bigint; agent: Address; t: bigint };

export function Merchant() {
  const [s, setS] = useState<Session>();
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [price, setPrice] = useState("40");
  const [rows, setRows] = useState<Row[]>();
  const { busy, feed, run } = useActions();
  const want = /^\d+(\.\d{1,6})?$/.test(price) ? parseUnits(price, 6) : -1n;

  return (
    <section className="page">
      <PageHeader title="Merchant" who="A merchant wallet. Decrypts what it received and delivers only on full payment.">See what you were actually paid and whether to deliver. You cannot decrypt the agent's cap or remaining budget.</PageHeader>
      <div className="sheet">
        <h2>Connect and choose the order price</h2>
        <div className="row">
          {!s ? <Btn kind="primary" busy={busy.connect} onClick={run("connect", async () => setS(await connect()))}>Connect merchant wallet</Btn> : <span>Merchant {addrLink(s.account)}</span>}
          <Field grow mono label="Vault address" value={vault} onChange={(v) => setVault(v as Address)} />
          <Field label="Order price (cUSDC)" inputMode="decimal" value={price} onChange={setPrice} />
        </div>
        <div className="mt-3">
          <Btn kind="primary" disabled={!s} busy={busy.load} wait="Decrypting through the Zama relayer, about 6 s per payment." onClick={run("load", async () => {
            const c = s!;
            const ids = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "paymentsOf", args: [c.account] });
            const out: Row[] = [];
            for (const id of ids) {
              const p = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [id] });
              out.push({ id, agent: p.agent, t: await decrypt(c, p.transferred as Hex, vault) });
            }
            setRows(out);
          })}>Load and decrypt my payments</Btn>
        </div>
      </div>
      {rows && (
        <div className="sheet">
          <h2>Payments to you</h2>
          {rows.length === 0 ? <p className="empty">No payments to this wallet yet.</p> : (
            <div className="scroll"><table className="ledger" role="table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">#</th><th role="columnheader" scope="col">From agent</th><th role="columnheader" scope="col" className="num">Received</th><th role="columnheader" scope="col">Decision</th></tr></thead>
              <tbody role="rowgroup">{rows.map((r) => (
                <tr role="row" key={String(r.id)}>
                  <td role="cell" data-label="#">{String(r.id)}</td><td role="cell" data-label="From agent">{addrLink(r.agent)}</td><td role="cell" data-label="Received" className="num"><span className="reveal">{formatUnits(r.t, 6)}</span></td>
                  <td role="cell" data-label="Decision">{want < 0n ? <span className="stamp moved0">Enter a valid order price</span> : r.t === want ? <span className="stamp paid">Paid in full: deliver</span> : r.t === 0n ? <span className="stamp refused">Refused: nothing received, do not deliver</span> : <span className="stamp moved0">Short: do not deliver</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}
      <Activity feed={feed} />
    </section>
  );
}
