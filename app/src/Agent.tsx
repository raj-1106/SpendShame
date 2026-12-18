import { useState } from "react";
import { decodeEventLog, formatUnits, isAddress, keccak256, parseUnits, toHex, type Address, type Hex } from "viem";
import { connect, decrypt, vaultAbi, DEFAULT_VAULT, type Session } from "./chain.ts";
import { Activity, Btn, PageHeader, Field, addrLink, useActions } from "./ui.tsx";

type Result = { id: bigint; merchant: Address; asked: bigint; sent: bigint; hash: Hex };

export function Agent() {
  const [s, setS] = useState<Session>();
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("40");
  const [order, setOrder] = useState("order-1");
  const [remaining, setRemaining] = useState<bigint>();
  const [results, setResults] = useState<Result[]>([]);
  const { busy, feed, note, run } = useActions();
  const asked = /^\d+(\.\d{1,6})?$/.test(amount) ? parseUnits(amount, 6) : -1n;

  const readRemaining = async (c: Session) => {
    const info = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "agentInfo", args: [c.account] });
    setRemaining(await decrypt(c, info[2] as Hex, vault));
  };

  return (
    <section className="page">
      <PageHeader title="Agent" who="The AI agent's wallet. Pays merchants within its encrypted cap and decrypts its own cap and remaining budget.">Connect the agent's wallet and pay a merchant. If the amount is over what you have left, the transaction still succeeds and moves 0. You, the company and the merchant can decrypt what actually moved.</PageHeader>
      <div className="sheet">
        <h2>Connect and pay</h2>
        <div className="row">
          {!s ? <Btn kind="primary" busy={busy.connect} onClick={run("connect", async () => setS(await connect()))}>Connect agent wallet</Btn> : <span>Agent {addrLink(s.account)}</span>}
          <Field grow mono label="Vault address" value={vault} onChange={(v) => setVault(v as Address)} />
        </div>
        <div className="row mt-3">
          <Field grow mono label="Merchant address" placeholder="0x…" value={merchant} onChange={setMerchant} />
          <Field label="Amount (cUSDC)" inputMode="decimal" value={amount} onChange={setAmount} />
          <Field label="Order id (hashed on chain)" value={order} onChange={setOrder} />
        </div>
        <div className="row mt-3">
          <Btn kind="primary" disabled={!s || !isAddress(merchant) || asked < 0n} busy={busy.pay} wait="Encrypting, sending, then decrypting what moved via the Zama relayer. Allow about 15 s." onClick={run("pay", async () => {
            const c = s!;
            const enc = await c.sdk.encrypt({ values: [{ type: "euint64", value: asked }], contractAddress: vault, userAddress: c.account });
            const hash = await c.walletClient.writeContract({
              address: vault, abi: vaultAbi, functionName: "pay",
              args: [merchant as Address, enc.encryptedValues[0] as Hex, enc.inputProof, keccak256(toHex(order))],
            } as never);
            const rc = await c.publicClient.waitForTransactionReceipt({ hash });
            if (rc.status !== "success") throw new Error(`reverted: ${hash}`);
            for (const log of rc.logs) {
              if (log.address.toLowerCase() !== vault.toLowerCase()) continue;
              const ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
              if (ev.eventName !== "Paid") continue;
              const sent = await decrypt(c, ev.args.transferred as Hex, vault);
              setResults((r) => [{ id: ev.args.paymentId, merchant: merchant as Address, asked, sent, hash }, ...r]);
              note(sent === 0n ? "Paid event emitted, 0 moved (over cap or underfunded)" : `Moved ${formatUnits(sent, 6)} cUSDC`, hash);
              await readRemaining(c);
              return;
            }
            throw new Error(`no Paid event in ${hash}`);
          })}>Pay merchant</Btn>
          <Btn disabled={!s} busy={busy.rem} wait="Decrypting through the Zama relayer, about 6 s." onClick={run("rem", async () => readRemaining(s!))}>Reveal my remaining budget</Btn>
        </div>
        {remaining !== undefined && <div className="stat mt-3"><div><span>My remaining budget</span><b className="reveal">{formatUnits(remaining, 6)}</b></div></div>}
      </div>
      {results.length > 0 && (
        <div className="sheet">
          <h2>This session</h2>
          <div className="scroll"><table className="ledger" role="table">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">#</th><th role="columnheader" scope="col">Merchant</th><th role="columnheader" scope="col" className="num">Asked</th><th role="columnheader" scope="col" className="num">Moved</th><th role="columnheader" scope="col">Outcome</th></tr></thead>
            <tbody role="rowgroup">{results.map((r) => (
              <tr role="row" key={r.hash}><td role="cell" data-label="#">{String(r.id)}</td><td role="cell" data-label="Merchant">{addrLink(r.merchant)}</td><td role="cell" data-label="Asked" className="num">{formatUnits(r.asked, 6)}</td><td role="cell" data-label="Moved" className="num">{formatUnits(r.sent, 6)}</td>
                <td role="cell" data-label="Outcome">{r.sent === 0n ? <span className="stamp refused">Refused: 0 moved</span> : r.sent === r.asked ? <span className="stamp paid">Paid in full</span> : <span className="stamp moved0">Partial</span>}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
      <Activity feed={feed} />
    </section>
  );
}
