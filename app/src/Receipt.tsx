import { useState } from "react";
import type { Address, Hex } from "viem";
import { publicClient, vaultAbi, DEFAULT_VAULT } from "./chain.ts";
import { Activity, Btn, PageHeader, Field, addrLink, useActions } from "./ui.tsx";

type Row = { id: number; agent: Address; merchant: Address; block: bigint; memo: Hex };

export function Receipt() {
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [rows, setRows] = useState<Row[]>();
  const { busy, feed, run } = useActions();
  return (
    <section className="page">
      <PageHeader title="Public receipts" who="Anyone, no wallet. Shows what is public on chain; values stay encrypted.">Anyone can check that payments happened: who paid whom, in which block, and the order hash. Amounts, caps and balances stay encrypted.</PageHeader>
      <div className="sheet">
        <div className="row">
          <Field grow mono label="Vault address" value={vault} onChange={(v) => setVault(v as Address)} />
          <Btn kind="primary" busy={busy.load} onClick={run("load", async () => {
            const out: Row[] = [];
            for (let id = 0; id < 100; id++) {
              try {
                const p = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [BigInt(id)] });
                out.push({ id, agent: p.agent, merchant: p.merchant, block: BigInt(p.blockNumber), memo: p.memo as Hex });
              } catch (e) {
                // only a contract revert past the last payment ends the list; RPC/network errors (and a missing contract at id 0) surface
                const walk = (e as { walk?: (f: (x: unknown) => boolean) => unknown }).walk;
                const named = (n: string) => !!walk?.call(e, (x) => (x as Error).name === n);
                if (named("ContractFunctionRevertedError") || (id > 0 && named("ContractFunctionZeroDataError"))) break;
                throw e;
              }
            }
            setRows(out);
          })}>Load receipts</Btn>
        </div>
      </div>
      {rows && (
        <div className="sheet">
          {rows.length === 0 ? <p className="empty">No payments yet.</p> : (
            <div className="scroll"><table className="ledger" role="table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">#</th><th role="columnheader" scope="col">Agent</th><th role="columnheader" scope="col">Merchant</th><th role="columnheader" scope="col" className="num">Block</th><th role="columnheader" scope="col">Order hash</th><th role="columnheader" scope="col">Amount</th></tr></thead>
              <tbody role="rowgroup">{rows.map((r) => (
                <tr role="row" key={r.id}><td role="cell" data-label="#">{r.id}</td><td role="cell" data-label="Agent">{addrLink(r.agent)}</td><td role="cell" data-label="Merchant">{addrLink(r.merchant)}</td><td role="cell" data-label="Block" className="num">{String(r.block)}</td>
                  <td role="cell" data-label="Order hash" className="mono">{r.memo.slice(0, 10)}…</td><td role="cell" data-label="Amount"><span className="redact-wrap"><span className="redact" aria-hidden="true" /><span className="sr">encrypted</span></span></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}
      <Activity feed={feed} />
    </section>
  );
}
