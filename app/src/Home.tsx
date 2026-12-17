import { EXPLORER, short } from "./ui.tsx";

const GH = "https://github.com/raj-1106/SpendShame";
const VAULT = "0x45a7838741959bc84cb7fd6bbc86b615fa41219f";
const TOKEN = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const SOURCIFY = `https://repo.sourcify.dev/97/${VAULT}`;
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

const addr = (a: string) => <a className="mono" href={`${EXPLORER}/address/${a}`} title={a} {...ext}>{short(a)}</a>;
const tx = (h: string) => <a className="mono" href={`${EXPLORER}/tx/${h}`} title={h} {...ext}>{short(h)}</a>;

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const steps = [
  ["M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z", "Company sets an encrypted cap", "The vault owner gives an agent a spend cap that is encrypted on chain."],
  ["M3 12h14M13 6l6 6-6 6", "Agent pays a merchant", "The amount actually transferred is encrypted too."],
  ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8", "Over cap moves 0, no revert", "A revert would let anyone binary-search the cap. The agent-merchant pair is then frozen until the owner calls setAgent."],
  ["M5 12l5 5 9-10", "Merchant decrypts and delivers", "The merchant decrypts only what it received and delivers only on full payment."],
];
const who = [
  ["Company", "Can decrypt", "Can decrypt", "Yes"],
  ["Agent", "Can decrypt its own", "Can decrypt its own", "Yes (decrypts the amount paid)"],
  ["Merchant", "No (a successful payment does show cap ≥ price)", "Decrypts its own incoming only", "One bit per payment: paid or refused. Cannot tell over-cap from an underfunded vault."],
  ["Stranger", "No", "No: decrypt refused by the ACL (try it on the Stranger page)", "No"],
  ["Public", "No", "No: the handle and the Paid event are visible, not the value", "No. Addresses, timing, payment count and the agent-to-merchant graph are public."],
];
const tryIt = [
  ["company", "Company", "Vault owner wallet", "Set caps, fund the vault, reveal the balance. Other wallets can fund but cannot set caps or reveal."],
  ["agent", "Agent", "Agent wallet", "Pay a merchant within the encrypted cap."],
  ["merchant", "Merchant", "Merchant wallet", "Decrypt what you were paid; deliver only on full payment."],
  ["stranger", "Stranger demo", "No wallet", "Try to decrypt with a random key and get refused."],
  ["receipts", "Public receipts", "No wallet", "See what anyone can see on chain."],
];
const txs = [
  ["Pay 40, delivered", "0xcd5864dad3bcc27c2e958a09d5177eec8606da5c78830231132effc234b45794"],
  ["Pay 80 over cap, moved 0, no revert", "0x15f370756a9b1168dfeed69639b0433443b4da68af0c4f7712a2ab85e76e19e6"],
  ["In-cap pay 40 while frozen, moved 0", "0x02e8e56fafd453e5fc64575e7039e1d3d1a0505cbef21da81e8f26611b2ba907"],
  ["setAgent clears the freeze", "0x526491e6f28c7f4f0286b31deb1f20d90b10e740ffb83045fdb76b455fdfc538"],
  ["402-style paid request, payment redeemed (pay 1; the server runs locally)", "0xac09ae36fcd5c099364dbde07ab6e5360acc2c36e3bd5b939690e31413cac466"],
];
const limits = [
  "BSC testnet only, test accounts only.",
  "Unaudited.",
  "A merchant learns one bit per payment: paid or refused.",
  "Addresses, timing, payment count and the agent-to-merchant graph are public.",
  "HCU is not measured; it is inferred from documented per-op costs.",
  "Wallet flows on this hosted site have not been exercised yet.",
  "cUSDCMock is a Zama-owned proxy that can be upgraded or paused.",
  "If the relayer or KMS is down, nobody can decrypt, so delivery stalls.",
];

export function Home() {
  return (
    <>
      <section className="hero card emph">
        <span className="chip info">BSC testnet · Zama FHEVM</span>
        <h1>Give an AI agent a confidential spend limit. Merchants get paid and never learn the cap.</h1>
        <p className="lede">A limited-spender vault over a confidential stablecoin on BSC testnet, built on Zama FHEVM. Caps and amounts stay encrypted on chain; an over-cap payment quietly moves 0 instead of reverting.</p>
        <div className="hero-actions">
          <a className="btn primary" href="#company">Open the demo</a>
          <a className="btn secondary" href={GH} {...ext}>Read the docs on GitHub</a>
        </div>
      </section>

      <ul className="proof">
        <li>Live on BSC testnet: vault {addr(VAULT)}</li>
        <li><a href={SOURCIFY} {...ext}>Verified source on Sourcify</a></li>
        <li>36 forge tests pass locally (mock FHEVM)</li>
      </ul>

      <section aria-labelledby="h-what">
        <h2 id="h-what">What happens</h2>
        <ol className="steps">
          {steps.map(([d, t, p], i) => (
            <li className="card" key={t}>
              {icon(d)}
              <span className="step">{i + 1}</span>
              <h3>{t}</h3>
              <p>{p}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="h-see">
        <h2 id="h-see">Who can see what</h2>
        <div className="card">
          <div className="scroll" role="region" tabIndex={0} aria-label="Who can see what">
            <table>
              <thead><tr><th scope="col">Who</th><th scope="col">Cap / remaining</th><th scope="col">Amount paid</th><th scope="col">Refused?</th></tr></thead>
              <tbody>{who.map(([w, ...c]) => <tr key={w}><th scope="row">{w}</th>{c.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <p className="hint">Source: <a href={`${GH}/blob/main/docs/CONFIDENTIALITY.md`} {...ext}>docs/CONFIDENTIALITY.md</a></p>
        </div>
      </section>

      <section aria-labelledby="h-try">
        <h2 id="h-try">Try it</h2>
        <ol className="try">
          {tryIt.map(([h, n, role, d]) => (
            <li className="card" key={h}>
              <a href={`#${h}`}>{n}</a> <span className="chip info">{role}</span>
              <p>{d}</p>
            </li>
          ))}
        </ol>
        <div className="banner info">The live demo vault belongs to the team's test wallets: owner <span className="mono">0xe8FbAD5d7D39768b672895cd3f77eCA181d80c63</span>, agent <span className="mono">0x747FcB605AdB71A31e5D6e31b9220569c920143d</span>, merchant <span className="mono">0x04C8d3F3230424A1bC92eac06266c1ffA02848Ca</span>. With your own wallet you can try the Deploy vault button on the Company page (not yet exercised live), or just read the public pages.</div>
      </section>

      <section aria-labelledby="h-ev">
        <h2 id="h-ev">Evidence</h2>
        <div className="card">
          <div className="scroll" role="region" tabIndex={0} aria-label="Evidence">
            <table>
              <thead><tr><th scope="col">Item</th><th scope="col">Link</th></tr></thead>
              <tbody>
                <tr><th scope="row">Vault</th><td>{addr(VAULT)}</td></tr>
                <tr><th scope="row">Verified source</th><td><a href={SOURCIFY} {...ext}>Sourcify</a></td></tr>
                <tr><th scope="row">Token: cUSDCMock</th><td>{addr(TOKEN)}</td></tr>
                <tr><th scope="row">Tests</th><td>36 forge tests pass locally (mock FHEVM)</td></tr>
                <tr><th scope="row">Code</th><td><a href={GH} {...ext}>github.com/raj-1106/SpendShame</a></td></tr>
                {txs.map(([n, h]) => <tr key={h}><th scope="row">{n}</th><td>{tx(h)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section aria-labelledby="h-lim">
        <h2 id="h-lim">Honest limits</h2>
        <div className="banner warn">
          <ul className="limits">{limits.map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      </section>

      <footer className="site-foot">
        <a href={GH} {...ext}>GitHub</a> · BSC testnet · Zama FHEVM
      </footer>
    </>
  );
}
