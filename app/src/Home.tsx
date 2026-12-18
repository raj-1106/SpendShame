import { EXPLORER, short } from "./ui.tsx";

const GH = "https://github.com/raj-1106/SpendShame";
const VAULT = "0x45a7838741959bc84cb7fd6bbc86b615fa41219f";
const TOKEN = "0xbD875FBC6048461f703691793049Da082CeF9e78";
const SOURCIFY = `https://repo.sourcify.dev/97/${VAULT}`;
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

const addr = (a: string) => <a className="mono" href={`${EXPLORER}/address/${a}`} title={a} {...ext}>{short(a)}</a>;
const tx = (h: string) => <a className="mono" href={`${EXPLORER}/tx/${h}`} title={h} {...ext}>{short(h)}</a>;
const bar = (what = "hidden") => <span className="redact-wrap"><span className="redact" aria-hidden="true" /><span className="sr">{what}</span></span>;

const steps = [
  ["The company sets a cap", "The owner encrypts a cap in the browser and calls setAgent. Only the company and that agent can decrypt it."],
  ["The agent pays", "It asks for an amount. The amount that actually moves is encrypted too; the agent, company and merchant can decrypt it."],
  ["Over the limit, 0 moves", "The transaction still succeeds. A revert would let anyone binary-search the cap. That agent's later payments to that merchant also move 0 until the owner calls setAgent again."],
  ["The merchant checks, then delivers", "The merchant decrypts what it received and delivers only if that equals the price."],
];
// A leading "|" renders a redaction bar before the text.
const who = [
  ["Company", "Can decrypt", "Can decrypt", "Yes"],
  ["Agent", "Can decrypt its own", "Can decrypt its own", "Yes (decrypts the amount paid)"],
  ["Merchant", "|A successful payment shows the cap is at least the price.", "Decrypts its own incoming only", "One bit per payment: paid or refused. Cannot tell over-cap from an underfunded vault."],
  ["Stranger", "|No", "|Refused by the access list. Try it on the Stranger page.", "|No"],
  ["Public", "|No", "|The handle and the Paid event are public; the value is not.", "|No. Addresses, timing, payment count and the agent-to-merchant graph are public."],
];
const tryIt = [
  ["company", "Company", "Vault owner wallet", "Set caps, fund the vault, reveal the balance. Other wallets can fund but cannot set caps or reveal."],
  ["agent", "Agent", "Agent wallet", "Pay a merchant within the encrypted cap."],
  ["merchant", "Merchant", "Merchant wallet", "Decrypt what you were paid. Deliver only if it equals the order price."],
  ["stranger", "Stranger demo", "No wallet", "Try to decrypt a payment with a random key. You should be refused."],
  ["receipts", "Public receipts", "No wallet", "See what anyone can see on chain: who paid whom and when. Amounts stay encrypted."],
];
// Values from docs/DEPLOYMENTS.md ("Vault with epoch freeze", current vault).
const log: [string, string, string, "paid" | "refused" | "moved0" | "cleared", string, string][] = [
  ["0", "Pay 40", "40", "paid", "Paid", "0xcd5864dad3bcc27c2e958a09d5177eec8606da5c78830231132effc234b45794"],
  ["1", "Pay 80, over the cap", "0", "refused", "Refused", "0x15f370756a9b1168dfeed69639b0433443b4da68af0c4f7712a2ab85e76e19e6"],
  ["5", "Pay 40, in cap but frozen", "0", "refused", "Refused", "0x02e8e56fafd453e5fc64575e7039e1d3d1a0505cbef21da81e8f26611b2ba907"],
  ["–", "setAgent again, freeze cleared", "–", "cleared", "Cleared", "0x526491e6f28c7f4f0286b31deb1f20d90b10e740ffb83045fdb76b455fdfc538"],
  ["6", "Pay 40 after the clear", "40", "paid", "Paid", "0x77b77bbabfc99180ab58fc785fd171fa3a6b71c8b4682744163acde02619758c"],
  ["7", "402 flow: pay 1, server answered 200", "–", "paid", "Paid", "0xac09ae36fcd5c099364dbde07ab6e5360acc2c36e3bd5b939690e31413cac466"],
];
const limits = [
  "BSC testnet only, test accounts only.",
  "Unaudited. The vault holds funds.",
  "A merchant learns one bit per payment: paid or refused.",
  "Addresses, timing, payment count and the agent-to-merchant graph are public.",
  "HCU is not measured; it is inferred from documented per-op costs.",
  "Wallet flows on this site were exercised with a scripted test wallet, not yet with MetaMask.",
  "cUSDCMock is a Zama-owned proxy that can be upgraded or paused.",
  "If the relayer or KMS is down, payments still go through but nobody can decrypt, so delivery stalls.",
];

export function Home() {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <p className="kicker">BSC testnet (97) · Unaudited · Test accounts only</p>
          <h1>Spend limits the merchant can't read.</h1>
          <p className="lede">SpendShame is a vault on BSC testnet that holds a confidential stablecoin for AI agents to spend. The company sets each agent an encrypted cap. If an agent asks for more than it has left, the transaction still succeeds and moves 0, so a revert can't be used to probe the cap.</p>
          <p className="hero-actions">
            <a className="btn primary" href="#company">Open the company console</a>
            <a className="textlink" href={GH} {...ext}>Read the README</a>
          </p>
        </div>
        <figure className="hero-log">
          <div className="scroll" role="region" tabIndex={0} aria-label="Payment log excerpt">
            <table className="ledger" role="table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">No</th><th role="columnheader" scope="col">Event</th><th role="columnheader" scope="col">Public sees</th><th role="columnheader" scope="col" className="num">Moved (decrypted)</th><th role="columnheader" scope="col">Result</th><th role="columnheader" scope="col">Tx</th></tr></thead>
              <tbody role="rowgroup">
                {log.map(([n, e, m, k, t, h]) => (
                  <tr role="row" key={h}>
                    <td role="cell" data-label="No">{n}</td>
                    <th role="rowheader" scope="row" data-label="Event">{e}</th>
                    <td role="cell" data-label="Public sees">{bar("encrypted")}</td>
                    <td role="cell" data-label="Moved (decrypted)" className="num">{m}</td>
                    <td role="cell" data-label="Result"><span className={`stamp ${k} tilt`}>{t}</span></td>
                    <td role="cell" data-label="Tx">{tx(h)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <figcaption>Excerpt of the payment log for vault 0x45a7…219f on BSC testnet. Bars are what the chain shows everyone. Numbers are the decrypted amounts recorded in docs/DEPLOYMENTS.md.</figcaption>
        </figure>
      </section>

      <p className="colophon">
        Vault {addr(VAULT)} · <a href={SOURCIFY} {...ext}>Source on Sourcify (status match, not exact_match)</a> · 36 forge tests, run locally on a mock FHEVM
      </p>

      <section className="sec" aria-labelledby="h-what">
        <h2 id="h-what">How a payment goes</h2>
        <ol className="steps">
          {steps.map(([t, p], i) => (
            <li key={t}>
              <span className="step">{String(i + 1).padStart(2, "0")}</span>
              <h3>{t}</h3>
              <p>{p}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="sec" aria-labelledby="h-see">
        <h2 id="h-see">Who can read what</h2>
        <div>
          <div className="scroll" role="region" tabIndex={0} aria-label="Who can read what">
            <table className="ledger" role="table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Who</th><th role="columnheader" scope="col">Cap / remaining</th><th role="columnheader" scope="col">Amount paid</th><th role="columnheader" scope="col">Can tell if refused</th></tr></thead>
              <tbody role="rowgroup">
                {who.map(([w, ...c]) => (
                  <tr role="row" key={w}>
                    <th role="rowheader" scope="row" data-label="Who">{w}</th>
                    {c.map((x, i) => (
                      <td role="cell" key={i} data-label={["Cap / remaining", "Amount paid", "Can tell if refused"][i]}>
                        {x.startsWith("|") ? <>{bar()} {x.slice(1)}</> : x}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint"><span className="redact-wrap"><span className="redact" aria-hidden="true" /></span> Black bar: this party cannot read it. Source: <a href={`${GH}/blob/main/docs/CONFIDENTIALITY.md`} {...ext}>docs/CONFIDENTIALITY.md</a></p>
        </div>
      </section>

      <section className="sec" aria-labelledby="h-try">
        <h2 id="h-try">Pages</h2>
        <div>
          <ol className="index">
            {tryIt.map(([h, n, role, d]) => (
              <li key={h}>
                <a href={`#${h}`}>{n}</a> <span className="label">{role}</span>
                <p>{d}</p>
              </li>
            ))}
          </ol>
          <div className="banner info">The demo vault belongs to the team's test wallets: owner <span className="mono">0xe8FbAD5d7D39768b672895cd3f77eCA181d80c63</span>, agent <span className="mono">0x747FcB605AdB71A31e5D6e31b9220569c920143d</span>, merchant <span className="mono">0x04C8d3F3230424A1bC92eac06266c1ffA02848Ca</span>. With your own wallet you can deploy a vault from the Company page; that button has not been used live. Or read the public pages.</div>
        </div>
      </section>

      <section className="sec" aria-labelledby="h-ev">
        <h2 id="h-ev">Evidence</h2>
        <div className="scroll" role="region" tabIndex={0} aria-label="Evidence">
          <table className="ledger" role="table">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Item</th><th role="columnheader" scope="col">Link</th></tr></thead>
            <tbody role="rowgroup">
              <tr role="row"><th role="rowheader" scope="row" data-label="Item">Vault</th><td role="cell" data-label="Link">{addr(VAULT)}</td></tr>
              <tr role="row"><th role="rowheader" scope="row" data-label="Item">Verified source</th><td role="cell" data-label="Link"><a href={SOURCIFY} {...ext}>Sourcify</a></td></tr>
              <tr role="row"><th role="rowheader" scope="row" data-label="Item">Token: cUSDCMock</th><td role="cell" data-label="Link">{addr(TOKEN)}</td></tr>
              <tr role="row"><th role="rowheader" scope="row" data-label="Item">Tests</th><td role="cell" data-label="Link">36 forge tests pass locally (mock FHEVM)</td></tr>
              <tr role="row"><th role="rowheader" scope="row" data-label="Item">Code</th><td role="cell" data-label="Link"><a href={GH} {...ext}>github.com/raj-1106/SpendShame</a></td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="limits" aria-labelledby="h-lim">
        <h2 id="h-lim">Honest limits</h2>
        <p className="label warnlabel">Read before using</p>
        <ol>{limits.map((l) => <li key={l}>{l}</li>)}</ol>
      </section>

      <footer className="site-foot">
        <a href={GH} {...ext}>GitHub</a> · BSC testnet (97) · Zama FHEVM · Test accounts only. Unaudited.
      </footer>
    </>
  );
}
