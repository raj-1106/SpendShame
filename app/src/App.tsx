import { useEffect, useState } from "react";
import { formatUnits, isAddress, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { connect, decrypt, vaultAbi, CUSDC, DEFAULT_VAULT, type Session } from "./chain.ts";
import { Activity, Btn, Field, PageHeader, WalletBadge, addrLink, useActions } from "./ui.tsx";
import { Home } from "./Home.tsx";
import { Merchant } from "./Merchant.tsx";
import { Receipt } from "./Receipt.tsx";
import { Stranger } from "./Stranger.tsx";
import { Agent } from "./Agent.tsx";
import artifact from "./SpendVault.artifact.json" with { type: "json" };

const fmt = (v: bigint) => formatUnits(v, 6);
const ZERO = "0x0000000000000000000000000000000000000000000000000000000000000000";
const balAbi = parseAbi(["function confidentialBalanceOf(address) view returns (bytes32)"]);

type Row = { id: bigint; merchant: Address; t: bigint };

function Company() {
  const [s, setS] = useState<Session>();
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [owner, setOwner] = useState<Address>();
  const [agent, setAgent] = useState("");
  const [cap, setCap] = useState("100");
  const [days, setDays] = useState("7");
  const [recipient, setRecipient] = useState("");
  const [fund, setFund] = useState("100");
  const [status, setStatus] = useState<{ active: boolean; until: number; remaining: string }>();
  const [rows, setRows] = useState<Row[]>();
  const [vaultBal, setVaultBal] = useState<string>();
  const { busy, feed, note, run } = useActions();

  useEffect(() => {
    if (!s) return;
    let live = true;
    setOwner(undefined);
    s.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "owner" }).then((o) => live && setOwner(o as Address)).catch(() => live && setOwner(undefined));
    return () => { live = false; };
  }, [s, vault]);
  const isOwner = !!s && !!owner && s.account.toLowerCase() === owner.toLowerCase();
  const need = () => { if (!s) throw new Error("connect a wallet first"); return s; };
  const write = async (fn: "setAgent" | "revokeAgent" | "allowOwnerBalance" | "allowRecipient" | "revokeRecipient", args: unknown[]) => {
    const c = need();
    const hash = await c.walletClient.writeContract({ address: vault, abi: vaultAbi, functionName: fn, args } as never);
    await c.publicClient.waitForTransactionReceipt({ hash });
    note(`${fn} confirmed`, hash);
  };

  return (
    <section className="page">
      <PageHeader title="Company console" who="The vault owner, using the owner wallet. Sets agent caps, funds the vault, reads what was spent.">Fund the vault, set an encrypted cap for an agent, and see what it paid. Only you and the agent can decrypt the cap and the remaining budget. A merchant can decrypt only what it received.</PageHeader>

      <div className="sheet">
        <h2><span className="step">1</span> Connect</h2>
        <p className="hint">Use the wallet that owns the vault. Network: BSC testnet (97).</p>
        <div className="row">
          {!s ? (
            <Btn kind="primary" busy={busy.connect} onClick={run("connect", async () => setS(await connect()))}>Connect wallet</Btn>
          ) : (
            <span>Connected as {addrLink(s.account)}</span>
          )}
          <Field grow mono label="Vault address" value={vault} onChange={(v) => setVault(v as Address)} />
        </div>
        {s && owner && !isOwner && (
          <div className="banner warn mt-3">
            This vault is owned by {addrLink(owner)}, not your wallet. Funding works from any account that holds cUSDC, but setting caps, revoking and revealing the balance will fail.
          </div>
        )}
        {s && isOwner && <div className="banner ok mt-3">You own this vault.</div>}
        <details className="mt-3">
          <summary>Deploy a new vault owned by my wallet</summary>
          <p className="hint" style={{ marginTop: 8 }}>Deploys a fresh SpendVault for cUSDCMock. You then fund it and set caps from this wallet.</p>
          <Btn
            busy={busy.deploy}
            disabled={!s}
            onClick={run("deploy", async () => {
              const c = need();
              const hash = await c.walletClient.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode as Hex, args: [CUSDC, c.account] } as never);
              const r = await c.publicClient.waitForTransactionReceipt({ hash });
              if (!r.contractAddress) throw new Error("no contract address");
              setVault(r.contractAddress);
              note(`New vault ${r.contractAddress}`, hash);
            })}
          >
            Deploy vault
          </Btn>
        </details>
      </div>

      <div className="sheet">
        <h2><span className="step">2</span> Fund the vault</h2>
        <p className="hint">A confidential transfer of cUSDCMock to the vault. The amount is hidden on chain.</p>
        <div className="row">
          <Field label="Amount (cUSDC)" inputMode="decimal" value={fund} onChange={setFund} />
          <Btn kind="primary" disabled={!s} busy={busy.fund} onClick={run("fund", async () => {
            const r = await need().sdk.createToken(CUSDC).confidentialTransfer(vault, parseUnits(fund, 6));
            note("Vault funded", (r as { txHash?: string }).txHash);
          })}>Send to vault</Btn>
        </div>
      </div>

      <div className="sheet">
        <h2><span className="step">3</span> Set the agent's cap</h2>
        <p className="hint">The cap is encrypted before it leaves your browser. Setting it again replaces the remaining budget and clears all freezes for this agent.</p>
        <div className="row">
          <Field grow mono label="Agent address" placeholder="0x…" value={agent} onChange={setAgent} />
          <Field label="Cap (cUSDC)" inputMode="decimal" value={cap} onChange={setCap} />
          <Field label="Valid for (days)" value={days} onChange={setDays} />
        </div>
        <div className="row mt-3">
          <Btn kind="primary" disabled={!s || !agent} busy={busy.cap} onClick={run("cap", async () => {
            const c = need();
            const enc = await c.sdk.encrypt({ values: [{ type: "euint64", value: parseUnits(cap, 6) }], contractAddress: vault, userAddress: c.account });
            const until = Math.floor(Date.now() / 1000) + Number(days) * 86400;
            await write("setAgent", [agent, enc.encryptedValues[0], enc.inputProof, until]);
          })}>Set encrypted cap</Btn>
          <Btn kind="danger" disabled={!s || !agent} busy={busy.revoke} onClick={run("revoke", () => write("revokeAgent", [agent]))}>Revoke agent</Btn>
        </div>
        <p className="hint mt-4">The agent can only pay merchants you allow. Allowing and revoking take effect immediately.</p>
        <div className="row">
          <Field grow mono label="Allowed merchant" placeholder="0x…" value={recipient} onChange={setRecipient} />
          <Btn kind="primary" disabled={!s || !agent || !isAddress(recipient)} busy={busy.allow} onClick={run("allow", () => write("allowRecipient", [agent, recipient]))}>Allow merchant</Btn>
          <Btn kind="danger" disabled={!s || !agent || !isAddress(recipient)} busy={busy.unallow} onClick={run("unallow", () => write("revokeRecipient", [agent, recipient]))}>Revoke merchant</Btn>
        </div>
      </div>

      <div className="sheet">
        <h2><span className="step">4</span> Monitor</h2>
        <p className="hint">Decrypts in your browser; you sign a one-time permit.</p>
        <div className="row">
          <Btn disabled={!s || !agent} busy={busy.status} onClick={run("status", async () => {
            const c = need();
            const [until, active, rem] = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "agentInfo", args: [agent as Address] });
            setStatus({ active, until: Number(until), remaining: rem === ZERO ? "not set" : fmt(await decrypt(c, rem as Hex, vault)) });
          })}>Agent status + remaining</Btn>
          <Btn disabled={!s || !agent} busy={busy.pays} onClick={run("pays", async () => {
            const c = need();
            const ids = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "paymentsBy", args: [agent as Address] });
            const out: Row[] = [];
            for (const id of ids) {
              const p = await c.publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [id] });
              out.push({ id, merchant: p.merchant, t: await decrypt(c, p.transferred as Hex, vault) });
            }
            setRows(out);
          })}>Payments</Btn>
          <Btn disabled={!s || !isOwner} busy={busy.bal} onClick={run("bal", async () => {
            const c = need();
            await write("allowOwnerBalance", []);
            const h = (await c.publicClient.readContract({ address: CUSDC, abi: balAbi, functionName: "confidentialBalanceOf", args: [vault] })) as Hex;
            setVaultBal(fmt(await decrypt(c, h, CUSDC)));
          })}>Reveal vault balance</Btn>
        </div>
        {(status || vaultBal !== undefined) && (
          <div className="stat">
            {status && (
              <>
                <div><span>Agent</span><b>{!status.active ? <span className="stamp refused">revoked</span> : status.until * 1000 < Date.now() ? <span className="stamp moved0">expired</span> : <span className="stamp paid">active</span>}</b></div>
                <div><span>Expires</span><b>{new Date(status.until * 1000).toLocaleDateString()}</b></div>
                <div><span>Remaining</span><b className={status.remaining === "not set" ? undefined : "reveal"}>{status.remaining}</b></div>
              </>
            )}
            {vaultBal !== undefined && <div><span>Vault balance</span><b className="reveal">{vaultBal}</b></div>}
          </div>
        )}
        {rows && (rows.length === 0 ? <p className="empty">No payments by this agent yet.</p> : (
          <div className="scroll mt-3"><table className="ledger" role="table">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">#</th><th role="columnheader" scope="col">Merchant</th><th role="columnheader" scope="col">Outcome</th></tr></thead>
            <tbody role="rowgroup">{rows.map((r) => (
              <tr role="row" key={String(r.id)}><td role="cell" data-label="#">{String(r.id)}</td><td role="cell" data-label="Merchant">{addrLink(r.merchant)}</td>
                <td role="cell" data-label="Outcome">{r.t === 0n ? <span className="stamp refused">refused: 0 moved</span> : <span className="stamp paid">paid {fmt(r.t)}</span>}</td></tr>
            ))}</tbody>
          </table></div>
        ))}
      </div>
      <Activity feed={feed} />
    </section>
  );
}

const pages = { home: Home, company: Company, agent: Agent, merchant: Merchant, receipts: Receipt, stranger: Stranger } as const;
type Page = keyof typeof pages;
const labels: Record<Page, string> = { home: "Home", company: "Company", agent: "Agent", merchant: "Merchant", receipts: "Public receipts", stranger: "Stranger demo" };

export function App() {
  const initial = location.hash.slice(1) as Page;
  const [page, setPage] = useState<Page>(Object.hasOwn(pages, initial) ? initial : "home");
  const go = (p: Page) => { location.hash = p; setPage(p); };
  useEffect(() => {
    const onHash = () => { const h = location.hash.slice(1); setPage(Object.hasOwn(pages, h) ? (h as Page) : "home"); };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [page]);
  const Active = pages[page];
  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <header className="top">
        <a className="brand" href="#home">SpendShame<small>BSC testnet · Zama FHEVM</small></a>
        <WalletBadge />
      </header>
      <nav className="tabs" aria-label="Sections">
        {(Object.keys(pages) as Page[]).map((p) => (
          <button key={p} onClick={() => go(p)} aria-current={p === page ? "page" : undefined}>{labels[p]}</button>
        ))}
      </nav>
      <main id="main" tabIndex={-1}><Active /></main>
    </div>
  );
}
