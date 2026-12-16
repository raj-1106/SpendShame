import { useCallback, useState, type ReactNode } from "react";
import type { Address } from "viem";

export const EXPLORER = "https://testnet.bscscan.com";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const addrLink = (a: Address) => (
  <a className="mono" href={`${EXPLORER}/address/${a}`} target="_blank" rel="noreferrer">{short(a)}</a>
);

export function Btn(p: { onClick: () => void; busy?: boolean; disabled?: boolean; kind?: "primary" | "danger"; children: ReactNode }) {
  return (
    <button className={`btn ${p.kind ?? ""}`} onClick={p.onClick} disabled={p.disabled || p.busy}>
      {p.busy && <span className="spin" aria-hidden />}
      {p.children}
    </button>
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
        <div className="card">
          <h2>Activity</h2>
          <ul className="activity">
            {feed.map((f, i) => (
              <li key={i} className={f.err ? "err" : ""} role={f.err ? "alert" : undefined}>
                {f.text} {f.tx && <a href={`${EXPLORER}/tx/${f.tx}`} target="_blank" rel="noreferrer">view tx ↗</a>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
