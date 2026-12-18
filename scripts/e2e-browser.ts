// Browser E2E for the SpendShame app. Run on WINDOWS node (WSL cannot reach the Windows Edge CDP port):
//   node scripts/e2e-browser.ts <baseUrl> <local|hosted> [--dry] [--from <step>]
// Headless Edge gets a window.ethereum whose requests are answered here with the role's key (keys never reach the page).
// --dry: connect each role + Stranger + Receipts only; eth_sendTransaction is refused. Full run sends 10 txs on chain 97.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBsc0 } from "viem/chains";

// Default fee estimate (~0.05 gwei) left a tx unmined on chain 97; pin 1 gwei (same as scripts/lib/sdk.ts).
const viemBsc = {
  ...viemBsc0,
  fees: { estimateFeesPerGas: async () => ({ maxFeePerGas: 1_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n }) },
};

try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); } catch {} // .env is optional
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};

const OUT = process.env.E2E_OUT ?? join(tmpdir(), "spendshame-e2e");
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9333;
const RPC = "https://bsc-testnet.bnbchain.org";
const MAX_TX = 15;

const [base, label, ...flags] = process.argv.slice(2);
if (!base || (label !== "local" && label !== "hosted")) throw new Error("usage: e2e-browser.ts <baseUrl> <local|hosted> [--dry] [--from <step>]");
const dry = flags.includes("--dry");
const from = flags.includes("--from") ? flags[flags.indexOf("--from") + 1] : undefined;
const STEPS = ["company-setagent", "company-recipient", "company-status", "agent-pay", "company-reset", "agent-pay-after-reset", "company-cap100", "merchant", "stranger", "receipts"];
if (from !== undefined && !STEPS.includes(from)) throw new Error(`--from must be one of: ${STEPS.join(", ")}`);

type Role = "company" | "agent" | "merchant";
type Step = { step: string; role: string; pass: boolean; txs: Hex[]; receipts: string[]; uiText: string; error?: string };
const accts = {
  company: privateKeyToAccount(need("COMPANY_PRIVATE_KEY") as Hex),
  agent: privateKeyToAccount(need("AGENT_PRIVATE_KEY") as Hex),
  merchant: privateKeyToAccount(need("MERCHANT_PRIVATE_KEY") as Hex),
};
const VAULT = "0x45a7838741959bc84cb7fd6bbc86b615fa41219f" as Address; // must match app/src/chain.ts DEFAULT_VAULT
if (!readFileSync(fileURLToPath(new URL("../app/src/chain.ts", import.meta.url)), "utf8").toLowerCase().includes(VAULT)) throw new Error("VAULT not found in app/src/chain.ts");
const A = accts.agent.address;
const M = accts.merchant.address;
const pub = createPublicClient({ chain: viemBsc, transport: http(RPC) });
const abi = parseAbi([
  "function isAllowedRecipient(address,address) view returns (bool)",
  "function agentInfo(address) view returns (uint48,bool,bytes32)",
  "function paymentsOf(address) view returns (uint256[])",
]);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const J = JSON.stringify;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let role: Role = "company";
let txCount = 0;
const results: Step[] = [];
let cur: Step;

// ---- CDP plumbing
let ws: WebSocket;
let seq = 0;
const pending = new Map<number, [(v: any) => void, (e: Error) => void]>();
const waiters: [string[], () => void][] = [];
const cdp = (method: string, params: object = {}) =>
  new Promise<any>((ok, no) => { const id = ++seq; pending.set(id, [ok, no]); ws.send(J({ id, method, params })); });
const next = (...ms: string[]) => new Promise<void>((ok) => { waiters.push([ms, ok]); setTimeout(ok, 15_000); });

function onMessage(data: string) {
  const m = JSON.parse(data);
  if (m.id) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p?.[1](new Error(m.error.message)); else p?.[0](m.result);
  } else if (m.method === "Runtime.bindingCalled" && m.params.name === "__e2e") {
    void onRequest(JSON.parse(m.params.payload));
  } else {
    for (const w of waiters.filter((w) => w[0].includes(m.method))) { waiters.splice(waiters.indexOf(w), 1); w[1](); }
  }
}

// ---- the injected wallet: answers eth_* for the current role
async function answer(method: string, params: any[]): Promise<unknown> {
  const a = accts[role];
  switch (method) {
    case "eth_requestAccounts":
    case "eth_accounts": return [a.address];
    case "eth_chainId": return "0x61";
    case "net_version": return "97";
    case "wallet_switchEthereumChain":
    case "wallet_addEthereumChain": return null;
    case "eth_sendTransaction": {
      const t = params[0];
      if (dry) throw new Error("dry run: eth_sendTransaction refused");
      if (String(t.from).toLowerCase() !== a.address.toLowerCase()) throw new Error(`from ${t.from} is not the ${role} account`);
      if (txCount >= MAX_TX) throw new Error(`tx cap ${MAX_TX} reached`);
      txCount++;
      const big = (x?: string) => (x === undefined ? undefined : BigInt(x));
      const wallet = createWalletClient({ account: a, chain: viemBsc, transport: http(RPC) });
      const hash = await wallet.sendTransaction({ to: t.to, data: t.data, value: big(t.value), gas: big(t.gas) });
      cur.txs.push(hash);
      return hash;
    }
    case "personal_sign": {
      if (dry) throw new Error("dry run: personal_sign refused");
      if (String(params[1]).toLowerCase() !== a.address.toLowerCase()) throw new Error(`address ${params[1]} is not the ${role} account`);
      return a.signMessage({ message: { raw: params[0] } });
    }
    case "eth_signTypedData_v4": {
      if (dry) throw new Error("dry run: eth_signTypedData_v4 refused");
      if (String(params[0]).toLowerCase() !== a.address.toLowerCase()) throw new Error(`address ${params[0]} is not the ${role} account`);
      const { domain, types: { EIP712Domain, ...types }, primaryType, message } = JSON.parse(params[1]);
      return a.signTypedData({ domain, types, primaryType, message });
    }
    default: {
      const r = await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: J({ jsonrpc: "2.0", id: 1, method, params }) })).json();
      if (r.error) throw new Error(r.error.message);
      return r.result;
    }
  }
}
async function onRequest({ id, method, params }: { id: number; method: string; params?: any[] }) {
  console.log(`  [${role}] ${method}`); // method names only, never params
  let res: unknown = null;
  let err: { message: string } | null = null;
  try { res = await answer(method, params ?? []); } catch (e) { err = { message: (e as Error).message.split("\n")[0] }; console.log(`  [${role}] ${method} -> ${err.message}`); }
  await cdp("Runtime.evaluate", { expression: `__e2eResolve(${id},${J(res ?? null)},${J(err)})` });
}
const PROVIDER = `(() => {
  const p = new Map(); let n = 0;
  window.__e2eResolve = (id, res, err) => { const f = p.get(id); p.delete(id); err ? f[1](Object.assign(new Error(err.message), { code: 4001 })) : f[0](res); };
  window.ethereum = { isMetaMask: false, on() {}, removeListener() {},
    request: ({ method, params }) => new Promise((ok, no) => { const id = ++n; p.set(id, [ok, no]); window.__e2e(JSON.stringify({ id, method, params })); }) };
})()`;

// ---- page helpers
async function ev(expression: string): Promise<any> {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor<T>(f: () => Promise<T | undefined | false>, what: string, ms = 180_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v !== undefined && v !== false) return v;
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
    await sleep(500);
  }
}
const text = (): Promise<string> => ev("document.body.textContent");
const fill = async (field: string, v: string) => {
  const ok = await ev(`(() => { const l = [...document.querySelectorAll('label.field')].find((l) => l.textContent.trim().startsWith(${J(field)})); if (!l) return false;
    const i = l.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${J(v)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  if (!ok) throw new Error(`no field "${field}"`);
};
const click = (btn: string) => waitFor(() => ev(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${J(btn)}); if (!b || b.disabled) return false; b.click(); return true; })()`), `button "${btn}"`, 30_000);
const feed = (): Promise<{ id: string; text: string; alert: boolean }[]> =>
  ev(`[...document.querySelectorAll('.tape-list li')].map((li) => ({ id: li.textContent + (li.querySelector('a')?.href ?? ''), text: li.textContent.trim(), alert: li.getAttribute('role') === 'alert' }))`);
const table = (): Promise<string[][]> => ev(`[...document.querySelectorAll('table.ledger tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim()))`);

// Rows are identified by text + tx link, not counted: the app caps its log at 8 rows, so a count can stay flat.
const snap = async () => new Set((await feed()).map((r) => r.id));
async function fresh(old: Set<string>) {
  const n = (await feed()).filter((r) => !old.has(r.id));
  const bad = n.find((r) => r.alert);
  if (bad) throw new Error(`UI alert: ${bad.text}`);
  return n;
}
/** Run `go`, then wait until `ok` returns a value; any new [role=alert] row fails immediately. */
async function act(go: () => Promise<unknown>, ok: string | (() => Promise<string | undefined | false>), ms?: number): Promise<string> {
  const old = await snap();
  await go();
  const t = await waitFor(async () => {
    const n = await fresh(old);
    return typeof ok === "string" ? n.find((r) => r.text.includes(ok))?.text : ok();
  }, typeof ok === "string" ? ok : "UI condition", ms);
  await waitFor(() => ev(`!document.querySelector('[aria-busy=true]')`), "idle buttons", 60_000); // let follow-up reads finish
  await fresh(old);
  cur.uiText = t;
  return t;
}
async function open(route: string, who?: Role) {
  if (who) role = who;
  // A hash change keeps the old document (React re-renders it), so "h1 present" is true before the reload lands and a
  // click can hit a document that is about to be replaced. Mark the old document; wait for an unmarked, loaded one.
  await ev("window.__stale = true").catch(() => {});
  const nav = next("Page.loadEventFired", "Page.navigatedWithinDocument");
  await cdp("Page.navigate", { url: `${base}#${route}` });
  await nav;
  await cdp("Page.reload");
  await waitFor(
    () => ev(`!window.__stale && document.readyState === 'complete' && !!document.querySelector('main h1')`).catch(() => false),
    "fresh page render",
    30_000,
  );
}
const connect = async (btn: string, prefix: string) => {
  const want = `${prefix} ${short(accts[role].address)}`;
  const seen = async () => (await text()).includes(want) && want;
  try { return await act(() => click(btn), seen, 15_000); } catch (e) { if (!/^timeout/.test((e as Error).message)) throw e; }
  return (await seen()) || act(() => click(btn), seen); // connect sends no tx, so a second click is safe
};
const shot = async (name: string) => {
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, "base64"));
};

// ---- steps
async function snapshot() {
  const [ok, info] = await Promise.all([
    pub.readContract({ address: VAULT, abi, functionName: "isAllowedRecipient", args: [A, M] }),
    pub.readContract({ address: VAULT, abi, functionName: "agentInfo", args: [A] }),
  ]);
  return { isAllowedRecipient: ok, agentInfo: { until: info[0], active: info[1], remaining: info[2] } };
}
async function step(name: string, who: string, f: () => Promise<void>) {
  cur = { step: name, role: who, pass: false, txs: [], receipts: [], uiText: "" };
  results.push(cur);
  console.log(`== ${name}`);
  try {
    await f();
    for (const h of cur.txs) cur.receipts.push((await pub.waitForTransactionReceipt({ hash: h })).status);
    if (!cur.receipts.every((s) => s === "success")) throw new Error(`receipts: ${cur.receipts.join(",")}`);
    cur.pass = true;
    await shot(`${label}-${name}`);
  } catch (e) {
    cur.error = (e as Error).message;
    try { await shot(`${label}-${name}-fail`); cur.uiText ||= (await text()).slice(0, 2000); } catch {}
    try {
      results.push({ step: "chain-snapshot", role: "-", pass: false, txs: [], receipts: [], uiText: J(await snapshot(), (_, v) => (typeof v === "bigint" ? v.toString() : v)) });
    } catch {}
    console.log(`repair hint (nothing is sent automatically): company allowRecipient(agent, merchant) and setAgent(agent, 100)`);
    throw e;
  }
}
const companyPage = async () => {
  await open("company", "company");
  const who = await connect("Connect wallet", "Connected as");
  await act(async () => {}, async () => (await text()).includes("You own this vault.") && "You own this vault.");
  cur.uiText = `${who}; You own this vault.`;
};
const setCap = async (cap: string) => {
  await fill("Agent address", A);
  await fill("Cap (cUSDC)", cap);
  await fill("Valid for", "7");
  await act(() => click("Set encrypted cap"), "setAgent confirmed");
};
const agentPage = async () => {
  await open("agent", "agent");
  await connect("Connect agent wallet", "Agent");
  await fill("Merchant address", M);
  await fill("Amount (cUSDC)", "10");
};
let orders = 0;
const runId = `${label}-${Date.now()}`;
const pay = async (expect: string) => {
  await fill("Order id", `${runId}-${++orders}`);
  await act(() => click("Pay merchant"), expect);
};
const allowed = async (want: boolean) => {
  await waitFor(async () => ((await pub.readContract({ address: VAULT, abi, functionName: "isAllowedRecipient", args: [A, M] })) === want ? "ok" : undefined), `isAllowedRecipient=${want}`, 30_000);
};
const stranger = async (id: string) => {
  await open("stranger");
  await fill("Payment #", id);
  await act(() => click("Try to decrypt as a stranger"), async () => {
    const t = await ev(`document.querySelector('[role=status]')?.textContent`);
    return t?.includes("Refused, as designed.") && t;
  });
};
const receipts = async (ids: string[]) => {
  await open("receipts");
  const t = await act(() => click("Load receipts"), async () => {
    const rows = await table();
    const ok = rows.length > 0 && ids.every((i) => rows.some((r) => r[0] === i)) && rows.every((r) => r[5].includes("encrypted"));
    return ok && `${rows.length} rows, ids ${rows.map((r) => r[0]).join(",")}, Amount cell: ${rows[0][5]}`;
  });
  return t;
};

async function main() {
  mkdirSync(OUT, { recursive: true });
  // preflight: gas
  for (const r of ["company", "agent"] as const) {
    const bal = await pub.getBalance({ address: accts[r].address });
    if (bal < parseEther("0.01")) throw new Error(`${r} has < 0.01 tBNB`);
  }
  const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, "--disable-extensions", `--user-data-dir=${join(OUT, "edge-e2e")}`, "about:blank"], { stdio: "ignore" });
  try {
    const targets: any[] = await waitFor(async () => {
      try { const t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); return t.some((x: any) => x.type === "page") ? t : undefined; } catch { return undefined; }
    }, "Edge CDP", 30_000);
    ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    ws.onmessage = (m) => onMessage(String(m.data));
    const dropAll = () => { for (const [, no] of pending.values()) no(new Error("CDP websocket closed")); pending.clear(); };
    ws.onclose = dropAll;
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => { dropAll(); no(new Error("CDP websocket failed")); }; });
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Runtime.addBinding", { name: "__e2e" });
    await cdp("Page.addScriptToEvaluateOnNewDocument", { source: PROVIDER });

    if (dry) {
      await step("dry-company", "company", companyPage);
      await step("dry-agent", "agent", async () => { await open("agent", "agent"); cur.uiText = await connect("Connect agent wallet", "Agent"); });
      await step("dry-merchant", "merchant", async () => { await open("merchant", "merchant"); cur.uiText = await connect("Connect merchant wallet", "Merchant"); });
      await step("stranger", "none", () => stranger("0"));
      await step("receipts", "none", async () => { cur.uiText = await receipts([]); });
      return;
    }

    let started = !from;
    const go = async (name: string, who: string, f: () => Promise<void>) => { if (name === from) started = true; if (started) await step(name, who, f); };
    const before = await pub.readContract({ address: VAULT, abi, functionName: "paymentsOf", args: [M] });
    const lastOld = before.length ? before[before.length - 1] : -1n; // new payments are the ids above this
    await go("company-setagent", "company", async () => { await companyPage(); await setCap("15"); });
    await go("company-recipient", "company", async () => {
      await fill("Allowed merchant", M);
      await act(() => click("Allow merchant"), "allowRecipient confirmed"); await allowed(true);
      await act(() => click("Revoke merchant"), "revokeRecipient confirmed"); await allowed(false);
      await act(() => click("Allow merchant"), "allowRecipient confirmed"); await allowed(true);
    });
    await go("company-status", "company", async () => {
      await act(() => click("Agent status + remaining"), async () => {
        const s = await ev(`Object.fromEntries([...document.querySelectorAll('.stat > div')].map((d) => [d.querySelector('span').textContent, d.querySelector('b').textContent.trim()]))`);
        return s.Agent === "active" && s.Remaining === "15" && J(s);
      });
    });
    await go("agent-pay", "agent", async () => {
      await agentPage();
      const seen: string[] = [];
      for (const want of ["Moved 10 cUSDC", "0 moved", "0 moved"]) { await pay(want); seen.push(cur.uiText); } // 3rd = freeze
      cur.uiText = seen.join(" | ");
    });
    await go("company-reset", "company", async () => { await companyPage(); await setCap("15"); });
    await go("agent-pay-after-reset", "agent", async () => { await agentPage(); await pay("Moved 10 cUSDC"); });
    await go("company-cap100", "company", async () => { await companyPage(); await setCap("100"); });
    let ids: string[] = [];
    await go("merchant", "merchant", async () => {
      await open("merchant", "merchant");
      await connect("Connect merchant wallet", "Merchant");
      await fill("Order price", "10");
      const want = ["deliver", "Refused", "Refused", "deliver"];
      const t = await act(() => click("Load and decrypt my payments"), async () => {
        const rows = (await table()).filter((r) => BigInt(r[0]) > lastOld);
        if (rows.length < 4) return undefined;
        if (rows.length !== 4 || !rows.every((r, i) => r[3].includes(want[i]))) throw new Error(`unexpected rows: ${J(rows.map((r) => [r[0], r[2], r[3]]))}`);
        ids = rows.map((r) => r[0]);
        return J(rows.map((r) => [r[0], r[2], r[3]]));
      });
      cur.uiText = t;
    });
    await go("stranger", "none", () => stranger(ids[0]));
    await go("receipts", "none", async () => { cur.uiText = await receipts(ids); });
  } finally {
    ws?.close();
    spawnSync("taskkill", ["/PID", String(edge.pid), "/T", "/F"]);
  }
}

try {
  await main();
} catch (e) {
  console.error(`FAIL: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/results-${label}${dry ? "-dry" : ""}.json`, J(results, null, 2));
  for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.step}  ${r.uiText.slice(0, 120)}`);
  console.log(`txs sent: ${txCount}`);
}
