# SpendShame - Plan (v3, Zama track)

Date: 2026-12-15. Repo: /home/raj/blockchain-projects/spendshame (local git only). Solo builder. Real deadline 2027-01-14 (official 2027-01-15 23:59 UTC).

## Result first
- GO-conditional. Primitive = our own `SpendVault.sol`, a limited-spender vault holding the real registry cUSDCMock on BSC testnet (chain 97), with semantics mirroring OZ PR #445 (cumulative encrypted allowance, clamp-to-zero, no revert).
- NO-GO on using the native OZ PR #445 limited operator over the existing cUSDCMock: PR #445 is unreleased (npm latest 0.5.3) and the deployed cUSDCMock lacks the 4-arg `setOperator` selector.
- Conditions: Day-2 spike (Dec 16: SDK `node()` encrypt + user-decrypt of a cUSDCMock transfer on 97) and Day-4 kill switch (Dec 18 23:59 UTC: four-step loop observed on 97 with tx hashes).
- If the kill switch fails: swap to Part B (treasury with hidden approval threshold), see "Fallback Part B".

## Why this project
- Pitch: a company gives an AI agent a confidential spend limit in a confidential stablecoin. Merchants get paid but never learn the cap or remaining budget. An over-cap payment moves 0 and does not revert, so the agent cannot be used to probe the limit through reverts; the merchant decrypts what it received and delivers only if paid in full.
- Why it can win: agent payments are a live 2026 theme; the design mirrors a primitive OZ merged one day ago (PR #445, 2026-12-14) and runs it on the real Zama registry token on BSC testnet; explicit confidentiality design with a per-party decrypt table and honest leak budget; short, visual demo loop (paid, refused, stranger fails).
- Prior art and differentiation:
  - MARC (github.com/Himess/marc-protocol): privacy layer for AI agent payments; Sepolia, archived, 2-arg `setOperator`, no amount limits.
  - KaJota AgentMandate (github.com/KaJota-inc/kajota-zama): closest precedent; encrypted agent spend cap clamped to 0, pool allowlist, velocity, expiry, kill switch; Sepolia; OZ 0.5.3 separate layer; targets pools.
  - Ours: merchant-facing payment plus delivery-gating receipt; BSC testnet; real registry token (cUSDCMock); PR #445-aligned semantics with a stated migration path; honest leak budget including merchant probing.

## What it solves
- Problem: an autonomous agent with a payment key is a blank cheque. Public on-chain limits reveal company budgets to every merchant and competitor; revert-on-over-limit lets anyone binary-search the limit.
- Users:
  - Company (vault owner): funds the vault, sets per-agent caps and expiries, revokes, sees everything in its vault.
  - AI agent: pays merchants within its cap; sees its own remaining budget and its own payment outcomes.
  - Merchant: receives payments, decrypts the received amount, delivers only on full payment.
  - Auditor (optional, cut-line): sees only a granted per-agent `spentTotal`.
- What stays private from whom: cap and remaining budget hidden from merchants and the public; payment amounts hidden from the public and from other merchants; vault balance hidden from everyone except the company (via explicit grant).
- What leaks (accepted, documented): addresses, timing, payment count, agent-to-merchant graph; expiry and active flag (cleartext); one bit per payment to the merchant (paid or refused); cash-out amounts if a merchant unwraps. See the Confidentiality table.

## How it solves it

### Architecture
- Token: existing registry pair USDCMock 0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc -> cUSDCMock 0xbD875FBC6048461f703691793049Da082CeF9e78 (registry 0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43).
- `SpendVault`: one per company, owner = company (constructor), immutable, no upgrade, no admin beyond owner. Holds cUSDCMock; keeps per-agent encrypted `remaining`.
- Agent: headless Node 22 script (`agent/agent.ts`) using @zama-fhe/sdk 3.9.2 `node()` + viem local account.
- Merchant: headless script (`merchant/merchant.ts`) plus a merchant page; reads its payments via the vault's on-chain index (no wide `eth_getLogs`), decrypts `t`, delivers only if `t == p`.
- Web app (Vite + React): company console, merchant page, public receipt page, stranger-decrypt demo.

### Contract interface (Solidity signatures)
```solidity
struct Agent { uint48 until; bool active; euint64 remaining; }
struct Payment { address agent; address merchant; euint64 transferred; bytes32 memo; uint64 blockNumber; }

constructor(IERC7984 token, address owner_);

function setAgent(address agent, externalEuint64 limit, bytes calldata proof, uint48 until) external; // onlyOwner; replaces (not adds to) remaining
function revokeAgent(address agent) external;                                                         // onlyOwner
function pay(address merchant, externalEuint64 amount, bytes calldata proof, bytes32 memo) external returns (uint256 paymentId); // active, non-expired agent
function withdraw(address to, externalEuint64 amount, bytes calldata proof) external;                 // onlyOwner
function allowOwnerBalance() external;            // onlyOwner; FLAGGED addition: FHE.allow(token.confidentialBalanceOf(this), owner)

function agentInfo(address agent) external view returns (uint48 until, bool active, euint64 remaining);
function payment(uint256 id) external view returns (Payment memory);
function paymentsOf(address merchant) external view returns (uint256[] memory);
function paymentsBy(address agent) external view returns (uint256[] memory);

event AgentSet(address indexed agent, uint48 until, euint64 remaining);
event AgentRevoked(address indexed agent);
event Paid(uint256 indexed paymentId, address indexed agent, address indexed merchant, euint64 transferred, bytes32 memo);
```
- `pay` logic (mirrors PR #445): `a = FHE.fromExternal(amount, proof)`; `ok = FHE.le(a, remaining)`; `send = FHE.select(ok, a, 0)`; `FHE.allowTransient(send, token)`; `t = token.confidentialTransfer(merchant, send)`; `remaining = FHE.sub(remaining, t)`; re-ACL `remaining` (allowThis, allow(owner), allow(agent)); `FHE.allow(t, agent)`, `FHE.allow(t, owner)`, `FHE.allow(t, merchant)` (explicit merchant grant so it does not depend on cUSDCMock internals); store Payment, push to `paymentsOf` / `paymentsBy`; emit `Paid` (emitted even when `t = 0`).
- Underfunded vault: the token's `tryDecrease` yields `t = 0`; `remaining` decrements by `t`, so it stays unchanged and consistent. No gas-observable branch difference beyond FHE select (both sides computed).
- Funding: company calls plain `cUSDCMock.confidentialTransfer(vault, ...)`. No operator approval needed.

### Off-chain signatures (TypeScript)
```ts
// agent/agent.ts
async function pay(merchant: Address, amount: bigint, memo: Hex): Promise<{ hash: Hex; paymentId: bigint; transferred: bigint }>;
async function myRemaining(): Promise<bigint>;
// merchant/merchant.ts
async function checkPayment(paymentId: bigint, price: bigint): Promise<"deliver" | "refuse">;
// scripts/e2e.ts
async function main(): Promise<void>; // runs kill-switch steps 1-4 + stranger, prints tx hashes
```

### Flows
- Company: deploy vault from its wallet (no factory; viem `deployContract`; each deploy needs the user's yes) -> mint+wrap cUSDCMock -> `confidentialTransfer` to vault -> `setAgent(agent, enc(cap), proof, until)` -> watch payments and per-agent remaining (decrypt) -> revoke if needed.
- Agent: encrypt amount with `contractAddress = vault`, `userAddress = agent` -> `pay` -> read `paymentId` from own tx receipt -> decrypt `t`; if `t == 0`, mark merchant failed and stop using it.
- Merchant: publishes price list off-chain (price committed before payment; memo = hash of order id) -> polls `paymentsOf(self)` -> decrypts `t` -> deliver if `t == p`, else refuse.
- Public: receipt page shows payment existence (ids, addresses, block, memo hash), never amounts. Stranger decrypt attempt fails live.

### Data flow
Agent encrypts -> encrypted input -> `pay` -> vault FHE clamp against `remaining` -> token moves `send` -> handle `t` ACL-granted to agent, owner, merchant -> Payment index in vault storage -> merchant and agent user-decrypt via relayer/KMS.

### Kill-switch loop (Day 4 = 2026-12-18 23:59 UTC)
All four steps must be observed on chain 97 by a headless Node agent script (`scripts/e2e.ts`) with tx hashes recorded in docs/DEPLOYMENTS.md:
1. Company sets an encrypted cap for the agent (`setAgent` tx).
2. Agent pays under the cap -> money moves; merchant decrypts `t == p`.
3. Agent pays over the cap -> 0 transferred, tx does not revert (status 1).
4. Merchant decrypts `t == 0` and refuses delivery; agent also decrypts `t == 0` and detects the denial.
- Pass = all four observed. Fail = switch to Part B.

## Confidentiality table
| Data item | Company | Agent | Merchant | Auditor | Public | Leak and mitigation |
|---|---|---|---|---|---|---|
| Cap (initial limit) | Decrypt | Decrypt (own) | No | No | No | Merchant infers cap >= p on success; none needed |
| Remaining | Decrypt | Decrypt (own) | No | No | No | One bit per payment ("remaining < p" on failure); probing mitigated by agent stopping after first failure, per-merchant rate limit (cut-line), price committed before pay |
| Requested amount `a` | No (only `t`) | Knows (plaintext) | No | No | No | None |
| Transferred `t` | Decrypt | Decrypt (own) | Decrypt (own incoming) | No | No | Ciphertext handle and event public; value not |
| Vault balance | Decrypt via `allowOwnerBalance` | No | No | No | No | Underfunding shows up as `t = 0` (indistinguishable from over-cap to merchant) |
| spentTotal (cut-line) | Decrypt | No | No | Decrypt if granted | No | Per-agent grant; revocation impossible once granted (ACL permanent) |
| Price `p` | Off-chain | Knows | Knows | No | No | Off-chain |
| Memo | Hash | Hash | Hash + preimage | No | Hash only | Must be a hash; cleartext memo leaks order |
| Addresses, timing, count, agent-merchant graph | Yes | Yes | Own | No | Yes | Inherent; documented |
| Expiry `until`, active flag | Yes | Yes | Readable | Readable | Readable | Cleartext by design; expired/revoked agent reverts (public) |
| Agent stops paying a merchant | Yes | Yes | Infers | Infers | Infers | Behavioral leak of a failure; accepted |
| Merchant unwrap amount | n/a | n/a | Yes | Yes | Yes (`finalizeUnwrap`) | Cash-out is public; documented |

## Threat model
- Stolen agent key: loss bounded by `remaining`, `until`, and `revokeAgent`. Mainnet: HSM/KMS key custody, short expiry, rotation.
- Merchant probing (raising prices to binary-search `remaining`): agent stops using a merchant after its first failure; price committed off-chain before pay; per-merchant rate limit (cut-line). Residual: about one bit per merchant.
- Front-running / replay of inputs: input proof is bound to vault + `msg.sender`; reuse by another sender fails (tested). Replay of the same agent tx gets a new nonce; it is a normal payment bounded by `remaining`.
- Operator over-approval: not applicable (vault custody instead of operator approval).
- Custody risk: the vault holds funds. Immutable; only owner `withdraw`; no upgrade, no other admin.
- Silent zero from underfunding: `t = 0` looks like a denial; company monitors balance via `allowOwnerBalance`; agent reports denials.
- Relayer/KMS downtime: payments still execute on-chain but the merchant cannot decrypt, so delivery stalls (safe failure). KMS trust out of scope.
- Dependency risk: cUSDCMock is a UUPS proxy upgradeable and pausable by Zama's owner; pause blocks all payments. Documented.
- Unaudited code: our vault and the PR #445 reference are unaudited; MAINNET.md requires an audit.

## Per-criterion table (estimates are guesses)
| Criterion | What 9+ shows | Our feature/evidence | How judge verifies | Est now -> target |
|---|---|---|---|---|
| Use case | Real pain, clear users, not a toy | Agent spend control with merchant delivery gating; prior-art comparison | README "What it is"; video first 30s | 6 -> 9 (guess) |
| Confidentiality design | What is encrypted, who decrypts, honest leaks | CONFIDENTIALITY.md table, THREAT_MODEL.md, PR #445-aligned semantics | Read docs; stranger decrypt fails live | 6 -> 9 (guess) |
| End-to-end functionality | Works on a real chain, reproducible | Kill-switch loop on 97 with tx hashes; `scripts/e2e.ts`; registry cUSDCMock | BscScan links in DEPLOYMENTS.md; run e2e | 3 -> 9 (guess) |
| UX | Clear flows, readable states | Company console, merchant page (Paid / Refused-0), receipt page | Live app link; video | 2 -> 8-9 (guess) |
| Mainnet readiness | Credible path, costs, risks | MAINNET.md (registry pair, audit, key mgmt, PR #445 migration), HCU.md measured | Read docs; HCU numbers | 3 -> 8-9 (guess) |

## Part A: machinery and file ownership
- Toolchain (pin exact versions in Phase 1): Foundry + @fhevm/forge cleartext stack; @openzeppelin/confidential-contracts 0.5.3 for interfaces; @zama-fhe/sdk 3.9.2 (Node >= 22); viem; Vite + React; Node 22 scripts.
- Evidence: docs/DEPLOYMENTS.md (addresses, tx hashes per kill-switch step), docs/HCU.md (measured), scripts/e2e.ts (reproduces the loop).
- Tests: forge unit + attack; e2e on 97.
- Docs: README in the user's order (centered header; What it is / How it works; screenshots labelled; "What is live today" table with checkable evidence + "Not done yet"; Live deployment; Trust and limitations; Under the hood; Setup and checks; Docs links; License; only true claims), ARCHITECTURE, CONFIDENTIALITY, THREAT_MODEL, MAINNET.
- File ownership:
  - contract-dev: `contracts/SpendVault.sol`, (stretch) `contracts/oz-native/*`, `docs/CONFIDENTIALITY.md`, `docs/THREAT_MODEL.md`
  - tester: `test/SpendVault.t.sol`, `test/SpendVaultAttack.t.sol`, `test/mocks/*`, `docs/HCU.md`
  - backend-dev: `agent/agent.ts`, `merchant/merchant.ts`, `scripts/e2e.ts`, `scripts/spike.ts`, `scripts/lib/sdk.ts`, `docs/ARCHITECTURE.md`
  - frontend-dev: `app/**` (company console, merchant page, receipt page, stranger demo)
  - designer: wireframe spec for app (in `docs/ARCHITECTURE.md` appendix or handed to frontend-dev)
  - devops: `foundry.toml`, `package.json`, `.env.example`, CI (only if it really runs), `docs/DEPLOYMENTS.md`, `docs/MAINNET.md`
  - marketing: README draft, video script, X post draft
  - reviewer: read-only review of each phase
- Gates needing the user's explicit yes at the time: generating/funding testnet keys, faucet use, minting USDCMock, each deploy to 97, Vercel, GitHub push, video upload, X post, submission.

## Phases (each independently verifiable)
| # | Phase | Owner | Files | Verify |
|---|---|---|---|---|
| 1 | Scaffold + pinned toolchain | devops | `foundry.toml`, `package.json`, `.env.example` | `forge build`, `node -v` >= 22, `npm ci` clean |
| 2 | Day-2 spike: SDK on 97 | backend-dev | `scripts/spike.ts`, `scripts/lib/sdk.ts` | Encrypt, cUSDCMock transfer to second key, recipient user-decrypts; latency logged (keys/faucet/mint need yes) |
| 3 | SpendVault + unit/attack tests | contract-dev, tester | `contracts/SpendVault.sol`, `test/*` | `forge test` passes full test list |
| 4 | Kill switch on 97 | backend-dev, devops | `agent/agent.ts`, `merchant/merchant.ts`, `scripts/e2e.ts`, `docs/DEPLOYMENTS.md` | Four steps observed with tx hashes (deploy needs yes) |
| 5 | Company console | frontend-dev | `app/**` | Manual: deploy, fund, setAgent, revoke, decrypt remaining on 97 |
| 6 | Merchant page, receipt page, stranger demo | frontend-dev | `app/**` | Paid / Refused-0 rendered from real payments; stranger decrypt error shown |
| 7 | Docs + evidence | contract-dev, tester, devops, marketing | `docs/*`, `README.md` | Every claim links to a tx, file, or test |
| 8 | Stretch: OZ-native mode (only if core done by Jan 3) | contract-dev | `contracts/oz-native/*` (vendored at 112d889) | Forge tests replicating the list against the native limited operator |

## Test list
- Forge unit/attack:
  - Under-cap payment moves funds; merchant balance increases by `a`.
  - Over-cap payment: `t = 0`, no revert, `remaining` unchanged.
  - Cumulative decrement across multiple payments.
  - Exact boundary: `a == remaining` passes; `remaining` becomes 0.
  - Expired agent reverts; revoked agent reverts.
  - Non-agent caller reverts.
  - Merchant can decrypt `t`; merchant cannot decrypt `remaining`.
  - Agent cannot decrypt another agent's `remaining` or `t`.
  - Stranger cannot decrypt `t`, `remaining`, or balance.
  - Vault underfunded: `t = 0`, `remaining` unchanged.
  - Proof bound to sender: another sender reusing (handle, proof) fails.
  - `withdraw` and `setAgent` are onlyOwner.
  - Events and index: `Paid` emitted on both success and zero; `paymentsOf` / `paymentsBy` correct.
  - `setAgent` replaces `remaining`.
- E2E on 97 (`scripts/e2e.ts`): kill-switch steps 1-4; stranger user-decrypt of `t` fails; all tx hashes printed and recorded.

## HCU measurement plan
- Inferred baseline (docs): token transfer about 586k HCU plus vault clamp about 366k, so `pay` is about 0.95M HCU, depth about 640k; limits 20M/tx, 5M depth.
- Measure: @fhevm/forge HCU reporting if available (unverified); otherwise sum ops from the documented per-op table and label it "inferred".
- On 97: success status of `pay`/`setAgent`/`withdraw` txs is evidence of staying under limits; record gas used.
- Output: docs/HCU.md table per function: ops, inferred HCU, measured HCU/gas, source.

## Schedule (Day 1 = Dec 15)
| Date | Work |
|---|---|
| Dec 15 (D1) | Plan, scaffold, pin toolchain, VERIFICATION.md |
| Dec 16 (D2) | Spike: SDK `node()` on 97, encrypt + user-decrypt of a cUSDCMock transfer (keys/faucet/mint need yes) |
| Dec 17 (D3) | SpendVault + forge tests |
| Dec 18 (D4) | Deploy to 97 (yes), agent + merchant scripts, kill switch by 23:59 UTC; pass/fail decision |
| Dec 19-21 | Company console; merchant page skeleton |
| Dec 22 | Office hours 10:00 UTC (questions below) |
| Dec 23 | Early 4 links in draft form: repo (push yes), live app (Vercel yes), X draft, rough video |
| Dec 24-26 | Buffer |
| Dec 27-30 | Merchant page, receipt page, stranger demo; CONFIDENTIALITY, THREAT_MODEL, ARCHITECTURE |
| Dec 31-Jan 1 | Buffer |
| Jan 2-3 | Polish; Jan 3 decision on OZ-native stretch |
| Jan 4-7 | Stretch or cut-lines; HCU.md; MAINNET.md |
| Jan 8-10 | README, screenshots, video script and recording |
| Jan 11 | Freeze (docs and typo fixes only) |
| Jan 12-13 | Final e2e re-run on 97, link check |
| Jan 14 | Submit (yes); X post (yes) |

Office hours questions (Dec 22): PR #445 release timeline; will registry tokens upgrade to limited operators; is ZamaBscConfig exported in released @fhevm/solidity; user-decrypt latency on 97; is `FHE.allow(t, merchant)` from a vault fine; cUSDCMock upgrade/pause policy; mainnet cUSDT on BSC; judges' view on vault vs native limited operator.

## Cut-lines (first to last)
1. OZ-native mode.
2. Auditor `spentTotal`.
3. Per-merchant rate limit.
4. Wrap/unwrap UI (use scripts instead).
5. Public receipt page.
- Never cut: kill-switch loop on 97; merchant refuse-on-0; stranger decrypt fails; confidentiality table; threat model; video.

## Fallback Part B: treasury with hidden approval threshold
- Trigger: Day-4 kill switch fails for a reason specific to spend-limit semantics (e.g. vault cannot use `t`, merchant ACL issues).
- Caveat: if the failure is in the SDK/relayer/97 infrastructure itself, Part B fails too; then fall back to our own OZ 0.5.3 ERC7984 token (loses the registry story). See open question 3.
- Concept: treasury holds cUSDCMock with an encrypted `threshold`. `requestPayout(to, amt)` pays amounts <= threshold immediately; above it, 0 moves now and a pending encrypted amount needs `approve(id)` by an approver.
- Signatures: `setThreshold(externalEuint64, bytes)`, `requestPayout(address to, externalEuint64 amt, bytes proof) returns (uint256 id)`, `approve(uint256 id)`, `reject(uint256 id)`.
- Swap checklist: rename the contract and replace the `pay` logic (same FHE pattern: le -> select -> confidentialTransfer); rewrite the test list (under, over, pending, approve, reject, ACL); re-run steps 1-4 as: set threshold, payout under, payout over -> 0 + pending, approver approves; merchant page becomes approver page; update README pitch, CONFIDENTIALITY, THREAT_MODEL; re-plan from Dec 19 with the same cut-lines.

## Risks
| Risk | Phase | Mitigation / verification |
|---|---|---|
| SDK `node()` fails on 97 from our machine | 2 | Day-2 spike; ask Zama Discord; fall back to the SDK version pinned in the integration test |
| cUSDCMock 0.5.x ACL differs (no `allow(from)` on `t`) | 2-3 | Verify source; if the vault cannot use `t`, compute `remaining` from `send` (weaker on underfunding) and document |
| @fhevm/forge cannot test against external cUSDCMock | 3 | Local OZ 0.5.3 ERC7984 mock as stand-in; e2e on 97 covers the real token |
| User-decrypt latency too slow for UX | 2, 6 | Measure; "decrypting" state; merchant polls |
| RPC `getLogs` limits | 4-6 | On-chain index + own-tx receipts only |
| cUSDCMock paused or upgraded by Zama | any | Documented dependency; e2e re-run Jan 12-13 |
| USDCMock mint access restricted | 2 | Check before spike; else request tokens via faucet/Discord |
| Schedule slip (solo) | all | Buffers, cut-lines, freeze Jan 11 |

## Verified vs unverified
- Verified (see VERIFICATION.md): PR #445 merged but unreleased, and its semantics; cUSDCMock proxy/impl, selectors, lack of the limit feature; ERC7984 master `_update` ACL; `tryDecrease` gives 0 when underfunded; SDK 3.9.2 API and bscTestnet preset; HCU per-op costs and limits; 97 host contracts; RPC log limits; prior art.
- Unverified: cUSDCMock's `allow(to)`/`allow(from)` behavior; vault able to `FHE.allow(t)`; SDK live on 97 from our machine; decrypt latency; ZamaBscConfig export; USDCMock mint access; BscScan source; @fhevm/forge external-token support; real HCU; hackathon submission editability.
- Inferred: HCU totals for `pay` and `transferFrom`.

## Open questions for the user
1. Approve adding `allowOwnerBalance()`? It is needed for the company to see its vault balance and is beyond the locked interface. Note: each transfer creates a new balance handle, so the grant goes stale after every payment; the owner (or the vault inside `pay`/`withdraw`) must re-grant. Simpler alternative: the vault re-grants `FHE.allow(balance, owner)` at the end of every state-changing call.
2. The explicit merchant grant `FHE.allow(t, merchant)` is included per the lead decision. Confirm.
3. If the SDK or relayer itself fails on Day 4, is the fallback "Part B on our own 0.5.3 token" acceptable? (Part B on cUSDCMock would fail too.)
4. Browser wallet for the company and merchant UI: MetaMask on 97 via the SDK browser path (unverified)? Or scripts only for signing, UI read-only?
5. Vercel project name and domain; X account to post from.
6. OK to keep `paymentsOf` / `paymentsBy` unpaginated for the demo (pagination noted in MAINNET.md)?
