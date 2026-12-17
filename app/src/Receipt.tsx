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
    <section>
      <PageHeader title="Public receipts" who="Anyone, no wallet: sees what is public on-chain, with values still encrypted.">Anyone can verify that payments happened: who paid whom, when, and an order hash. Amounts, caps and balances stay encrypted.</PageHeader>
      <div className="card">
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
        <div className="card">
          {rows.length === 0 ? <p className="empty">No payments yet.</p> : (
            <div className="scroll"><table>
              <thead><tr><th scope="col">#</th><th scope="col">Agent</th><th scope="col">Merchant</th><th scope="col">Block</th><th scope="col">Order hash</th><th scope="col">Amount</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}><td>{r.id}</td><td>{addrLink(r.agent)}</td><td>{addrLink(r.merchant)}</td><td>{String(r.block)}</td>
                  <td className="mono">{r.memo.slice(0, 10)}…</td><td><span className="chip mute">🔒 encrypted</span></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}
      <Activity feed={feed} />
    </section>
  );
}
