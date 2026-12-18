import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Address } from "viem";

export const EXPLORER = "https://testnet.bscscan.com";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const addrLink = (a: Address) => (
  <a className="mono" href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{short(a)}</a>
);

/** `wait` is a hint shown beside the button while it is busy (for slow steps such as relayer decryption). */
export function Btn(p: { onClick: () => void; busy?: boolean; disabled?: boolean; kind?: "primary" | "danger"; wait?: string; children: ReactNode }) {
  return (
    <>
      <button className={`btn ${p.kind ?? ""}`} onClick={p.onClick} disabled={p.disabled || p.busy} aria-busy={p.busy}>
        {p.busy && <span className="spin" aria-hidden />}
        {p.children}
      </button>
      {p.busy && p.wait && <span className="wait" role="status">{p.wait}</span>}
    </>
  );
}

export function PageHeader({ title, who, children }: { title: string; who: string; children: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      <p className="lede">{children}</p>
      <p className="who"><span className="who-label">Who uses this page</span> {who}</p>
    </header>
  );
}

/** Read-only wallet indicator: eth_accounts only, never prompts a connection. */
export function WalletBadge() {
  const eth = (window as unknown as { ethereum?: any }).ethereum;
  const [addr, setAddr] = useState<string>();
  useEffect(() => {
    if (!eth?.request) return;
    const set = (a: unknown) => setAddr(Array.isArray(a) && typeof a[0] === "string" ? a[0] : undefined);
    Promise.resolve(eth.request({ method: "eth_accounts" })).then(set, () => setAddr(undefined));
    eth.on?.("accountsChanged", set);
    return () => eth.removeListener?.("accountsChanged", set);
  }, [eth]);
  return (
    <div aria-live="polite">
      {!eth ? <span className="wallet">No wallet</span>
        : addr ? <span className="wallet on" title={addr}>Wallet {short(addr)}</span>
        : <span className="wallet">Wallet not connected</span>}
    </div>
  );
}

export function Field(p: { label: string; value: string; onChange: (v: string) => void; grow?: boolean; placeholder?: string; mono?: boolean; inputMode?: "decimal" }) {
  return (
    <label className={`field ${p.grow ? "grow" : ""}`}>
      {p.label}
      <input className={p.mono ? "mono" : ""} inputMode={p.inputMode} value={p.value} placeholder={p.placeholder} onChange={(e) => p.onChange(e.target.value)} />
    </label>
  );
}

/** One busy flag per action name, plus a shared activity feed (tx hashes become explorer links). */
export function useActions() {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [feed, setFeed] = useState<{ text: string; err?: boolean; tx?: string }[]>([]);
  const note = useCallback((text: string, tx?: string, err?: boolean) => setFeed((f) => [{ text, tx, err }, ...f].slice(0, 8)), []);
  const run = useCallback(
    (name: string, f: () => Promise<unknown>) => async () => {
      setBusy((b) => ({ ...b, [name]: true }));
      try { await f(); } catch (e) { note(`${name} failed: ${(e as Error).message.split("\n")[0]}`, undefined, true); }
      setBusy((b) => ({ ...b, [name]: false }));
    },
    [note],
  );
  return { busy, feed, note, run };
}

export function Activity({ feed }: { feed: { text: string; err?: boolean; tx?: string }[] }) {
  return (
    <div aria-live="polite">
      {feed.length > 0 && (
        <section className="tape">
          <h2>Activity log</h2>
          <ul className="tape-list">
            {feed.map((f, i) => (
              <li key={i} className={f.err ? "err" : ""} role={f.err ? "alert" : undefined}>
                {f.text} {f.tx && <a href={`${EXPLORER}/tx/${f.tx}`} target="_blank" rel="noreferrer">view tx</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
