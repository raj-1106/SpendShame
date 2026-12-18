<div align="center">

# SpendShame

**Give an AI agent a confidential spend limit. Merchants get paid and never learn the cap.**

A limited-spender vault over a confidential stablecoin on BSC testnet, built on Zama FHEVM. The company funds a vault and sets an encrypted cap per agent. The agent pays merchants; an over-cap payment moves 0 and does not revert, so the cap cannot be probed through reverts. A per-merchant encrypted freeze limits probing by repeated payments: after a payment that moves 0 for a non-zero amount, that agent's later payments to that merchant also move 0 until the owner calls `setAgent` again.

**Live app: https://spend-shame.vercel.app/** (BSC testnet, needs a browser wallet)

</div>

## What it is

**The problem.** An autonomous agent with a payment key is a blank cheque. Public on-chain limits reveal a company's budget to every merchant and competitor, and a limit that reverts when exceeded lets anyone binary-search it.

**The solution.** `SpendVault` holds the real registry token cUSDCMock. Each agent has an encrypted `remaining` budget. A payment is clamped against it under encryption: within budget, money moves; over budget, 0 moves and the transaction still succeeds. The merchant decrypts what it actually received and delivers only if paid in full.

## How it works

**Encrypted cap.** The company encrypts a cap and calls `setAgent`. Only the company and that agent can decrypt it.

**Clamp, don't revert.** `pay` computes `send = remaining >= amount ? amount : 0` on ciphertexts, transfers `send`, and subtracts what was actually transferred. Merchants see only one bit per payment: paid or refused.

**Freeze after a refusal (deployed, run on chain 97).** In the contract, after any payment where a non-zero amount moved 0 (over cap, or an underfunded vault), an encrypted per-(agent, merchant) flag is set and later payments by that agent to that merchant send 0. A zero-amount payment does not freeze, and nothing reverts. Each agent has an epoch that `setAgent` bumps; a flag counts only in its own epoch, so calling `setAgent` again clears all of that agent's merchant freezes at once (the only way to clear).

**Delivery-gating receipt.** The vault grants the transferred amount to the agent, the company and the merchant. The merchant decrypts it and delivers only if it equals the price. A public receipt page shows that payments happened (who, to whom, block, memo hash) and never amounts.

## Screenshots

Live data on BSC testnet (chain 97), test accounts only.

| Home (desktop) | Home (mobile, 375 px) |
|---|---|
| ![Home page, desktop](docs/screenshots/home-desktop.png) | ![Home page, mobile](docs/screenshots/home-mobile.png) |

Home screenshots: rendered from the local production build with headless Edge, no wallet connected; the page shows static testnet evidence links.

| Company console | Merchant page |
|---|---|
| ![Company console](docs/screenshots/company-console.png) | ![Merchant page](docs/screenshots/merchant.png) |

| Public receipts | Stranger refused |
|---|---|
| ![Public receipts](docs/screenshots/receipts.png) | ![Stranger decrypt refused](docs/screenshots/stranger.png) |

## What is live today

Chain: BSC testnet (97).

| Piece | Evidence |
|---|---|
| SpendVault deployed (current: hashed memos, recipient allowlist, epoch freeze, two-step ownership) | [0x45a7838741959bc84cb7fd6bbc86b615fa41219f](https://testnet.bscscan.com/address/0x45a7838741959bc84cb7fd6bbc86b615fa41219f), deploy tx [0xf6c71e…8726](https://testnet.bscscan.com/tx/0xf6c71e7415040de73636b6c44554f9b5c35a442d1af224e87863923a67fe8726). Earlier vaults without the freeze are kept in [DEPLOYMENTS](docs/DEPLOYMENTS.md) |
| SpendVault source verified on Sourcify (status `match`; no metadata hash, so not `exact_match`) and on BscScan | [Sourcify API](https://sourcify.dev/server/v2/contract/97/0x45a7838741959bc84cb7fd6bbc86b615fa41219f), [source page](https://repo.sourcify.dev/97/0x45a7838741959bc84cb7fd6bbc86b615fa41219f), [BscScan code tab](https://testnet.bscscan.com/address/0x45a7838741959bc84cb7fd6bbc86b615fa41219f#code); method in [docs/VERIFICATION.md](docs/VERIFICATION.md) |
| Real registry token | cUSDCMock [0xbD875F…9e78](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Encrypted cap set | [setAgent tx](https://testnet.bscscan.com/tx/0x51ffab7b29bdcf96ab2fec8c1d18ffc26e997d900c5bf8456ff943389552a526) |
| Under-cap payment: merchant decrypts 40, delivers | [pay tx](https://testnet.bscscan.com/tx/0x2cdc1aafda46bc9d1d7f4e48e9f866d4adcdc3e5281072e92f9596c8e69430e6) |
| Over-cap payment: 0 moved, no revert, merchant refuses | [pay tx](https://testnet.bscscan.com/tx/0xc31e0111a22288d36a919103bb055b7dbaf294b91cec430b80f49581c3234efa) |
| Re-run with hashed memo: pay 40 under cap, memo is keccak256("order-1") | [pay tx](https://testnet.bscscan.com/tx/0x27f298bde224d0beb6dcb620ebc0613dca95b4024f2b4218804847328c81cc79); over-cap re-run: [pay tx](https://testnet.bscscan.com/tx/0x8d123dd848b5c8af716b3ef9e2bda380afeb8a54388e9878d4e73a3220f31f7d) |
| Owner decrypts vault balance = 520 via `allowOwnerBalance` | [allowOwnerBalance tx](https://testnet.bscscan.com/tx/0x90f644627b6e473cfe92466e8c62890f1a40866a2ab8ba63c952f64250d15d61) |
| Underfunded case: cap 5000, pay 620 > balance 520 moves 0 (t == 0), remaining unchanged, merchant refuses | [setAgent tx](https://testnet.bscscan.com/tx/0xb498bf7892c93ba023973e49a86a3636b658300c8af17d6a686b2dc86f05ac9c), [pay tx](https://testnet.bscscan.com/tx/0x4ddd28476a94aa4d3b18acf4cc4dd157b6321153f92750b6a065bb405c5254c5) |
| Stranger cannot decrypt | Refused live ("not entitled to decrypt"); see [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) |
| Current vault, e2e with the allowlist: allowRecipient, pay 40, over-cap pay 80 moves 0, underfunded moves 0 | [allowRecipient tx](https://testnet.bscscan.com/tx/0x98a0e3eabe4a5813f7ce7611d8887127732cd47af75ae219156c9d81a22d2294), [pay 40](https://testnet.bscscan.com/tx/0x49c8fd467f12b105f8ed78dd08aeede5ca75b7b9e0080d34d56ca0e89151a3ce), [pay 80](https://testnet.bscscan.com/tx/0x02e25af7b6188ef91007780ddbd9ffad1403d99739fb452bd2d9087f5cf1f1e5) |
| Current vault e2e, all checks PASS: pay 40 delivered, over-cap pay moves 0, underfunded moves 0 and freezes the pair, frozen in-cap pay moves 0, `setAgent` clears it and the next pay moves the full amount | [pay 40](https://testnet.bscscan.com/tx/0xcd5864dad3bcc27c2e958a09d5177eec8606da5c78830231132effc234b45794), [over-cap](https://testnet.bscscan.com/tx/0x15f370756a9b1168dfeed69639b0433443b4da68af0c4f7712a2ab85e76e19e6), [frozen in-cap](https://testnet.bscscan.com/tx/0x02e8e56fafd453e5fc64575e7039e1d3d1a0505cbef21da81e8f26611b2ba907), [after setAgent](https://testnet.bscscan.com/tx/0x77b77bbabfc99180ab58fc785fd171fa3a6b71c8b4682744163acde02619758c); 402 flow: [paid and redeemed](https://testnet.bscscan.com/tx/0xac09ae36fcd5c099364dbde07ab6e5360acc2c36e3bd5b939690e31413cac466) |
| Unit and attack tests | 37 forge tests pass locally in [test/SpendVault.t.sol](test/SpendVault.t.sol), against a local stand-in token and mock FHEVM (they cover the freeze, epoch clearing and two-step ownership). A manual check of 6 mutations (drop the epoch compare, no epoch bump, drop the non-zero-amount check, drop the old-flag `or`, the old `not(inCap)` condition, a merchant ACL grant on the flag) found each caught by at least one test |
| 402 merchant server and scripted agent (runs locally, not hosted; `scripts/e2e402.ts` ran against chain 97, 6 txs, all checks passed) | [merchant/server.ts](merchant/server.ts) answers 402 with an x402-style custom scheme (`confidential-exact`) and redeems on a receipt check; [agent/loop.ts](agent/loop.ts) drives it. `npx tsx merchant/decide.test.ts` and `npx tsx merchant/server.test.ts` (no chain, throwaway env; run from a directory without a `.env`) pass locally; the RPC is unreachable in that test, so the 200 path is exercised only by `scripts/e2e402.ts` on chain 97 |
| Web app | Hosted at https://spend-shame.vercel.app/ (HTTP 200; bundle `index-DWU5vLNz.js` was byte-identical to the local build on 2026-12-18, before the `Home.tsx` line-49 text change, which the hosted site picks up only after the next push and deploy). Pages: home (landing page: flow, who-can-see-what, evidence links, limits; the default route), company console, agent, merchant, public receipts, stranger demo, linked from a tab nav. Wallet flows (connect, encrypt, pay, decrypt) were exercised on the hosted site and on the local build by a scripted injected wallet, not MetaMask: every step passed, 10 txs per target, see [DEPLOYMENTS](docs/DEPLOYMENTS.md#browser-driven-run-headless-edge-with-an-injected-test-wallet-2026-12-18) |
| CI | Workflow `ci` (job `check`: npm ci, forge soldeer install, forge test, tsc, build:app, forge build, sync:artifact, artifact git diff) succeeded on runs [50122035971](https://github.com/raj-1106/SpendShame/actions/runs/50122035971), [50061446216](https://github.com/raj-1106/SpendShame/actions/runs/50061446216), [50045500354](https://github.com/raj-1106/SpendShame/actions/runs/50045500354), [50038671327](https://github.com/raj-1106/SpendShame/actions/runs/50038671327). An earlier run, [50037971384](https://github.com/raj-1106/SpendShame/actions/runs/50037971384), failed on `actions/checkout` with a SHA-256 object-format repo; fixed with `GIT_DEFAULT_HASH: sha256` |

All hashes and the step-by-step table are in [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md). The rows for earlier vaults came from earlier versions of `scripts/e2e.ts` (see DEPLOYMENTS). The current `scripts/e2e.ts` (13 txs) and `scripts/e2e402.ts` (6 txs) both ran on the current vault and every check passed; the freeze sequence there is the on-chain evidence for the freeze.

### Not done yet
- Measured gas on chain 97 (7 payments, see [docs/HCU.md](docs/HCU.md)) differs by about 17.5k (1.5%) between the first payment to a merchant after each `setAgent` and later ones; in these samples the difference lines up with that, not with paid versus refused. The cause is inferred, not proven, and the sample is small. Two-step ownership is tested but no ownership transfer ran on chain.
- The 402 server keeps redeemed ids and nonces in memory only (a restart forgets the redeemed set; outstanding nonces expire after 10 minutes and are capped at 1000). The payer must present the nonce, which is never on chain, so watchers of `Paid` events cannot redeem a payment.
- Handles granted before an ownership transfer stay readable by the old owner.
- No demo video.
- The browser run used a scripted wallet, not MetaMask. Not exercised in a browser: the Deploy vault button, Fund ("Send to vault"), Revoke agent, "Payments" and "Reveal vault balance" on Company, "Reveal my remaining budget" on Agent, real MetaMask or any extension wallet, other browsers, mobile.
- HCU for `pay` is measured on the local forge stack with a mock token: about 1.135M per call, depth 595k, the same in every branch (see [docs/HCU.md](docs/HCU.md)). It was not read on chain 97 and the real token transfer was not metered. The new `pay` max is 1,105,572 gas in the local mock-FHEVM report (previous build 1,044,058); that is not HCU.
- The first run's two payments (the first under-cap and over-cap rows above) carry cleartext memos; only the re-run uses a hashed memo.
- The vault balance decrypt was shown live by script, but its grant goes stale after each transfer (the owner must call `allowOwnerBalance` again).
- The in-app Deploy vault button exists but has not been used live; the deployed vault was deployed by script.
- Not built: auditor view, per-merchant rate limit, OpenZeppelin-native limited-operator mode.
- No security audit.

## Live deployment
The app is hosted on Vercel at https://spend-shame.vercel.app/ and talks to BSC testnet (chain 97) and Zama's testnet relayer from the browser. It defaults to the current vault above. Company, agent, merchant and stranger roles each need their own wallet; the merchant and public receipts pages only read.

## Trust and limitations
- The vault holds funds. It is immutable and only the owner can withdraw, but it is **unaudited**.
- cUSDCMock is a proxy that Zama's owner can upgrade or pause; a pause blocks all payments.
- Addresses, timing, payment count and the agent-to-merchant graph are public. Expiry and active flag are cleartext.
- Merchants learn one bit per payment (paid or refused). An agent that stops paying a merchant also leaks. A merchant cannot tell an over-cap refusal from an underfunded vault (both decrypt to 0 and both freeze), and it can infer it is frozen when later payments also move 0. The freeze bounds balance probing to one zero result per merchant per epoch but does not eliminate it. An underfunded vault freezes every merchant it fails to pay until the owner calls `setAgent`. `setAgent` calls are public, so observers see that an agent was re-capped, not why. Deployed on the current vault and exercised on chain 97 (see DEPLOYMENTS).
- If the relayer or KMS is down, payments still execute but nobody can decrypt, so delivery stalls.

Details: [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md), [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Under the hood
- Contract: Solidity 0.8.27, Zama FHEVM via `@fhevm/solidity` 0.14.9 (`ZamaBscConfig`), OpenZeppelin confidential-contracts 0.5.3 interfaces.
- Off-chain: `@zama-fhe/sdk` 3.9.2 (`node()` and `web()` relayers), viem, Node 22+.
- Why a vault: OpenZeppelin's native limited operator (PR #445) is unreleased and the deployed cUSDCMock lacks it. The vault mirrors its semantics. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- Chain-97 token: registry pair USDCMock (open `mint`) to cUSDCMock.

## Setup and checks

Requires Node 22+ and [Foundry](https://getfoundry.sh).

```bash
npm install
forge soldeer install
forge test                      # 37 tests, local mock FHEVM
cp .env.example .env            # fill RPC URL and three testnet keys
npx tsx scripts/fund.ts 1000    # mint USDCMock + wrap to cUSDCMock (company key)
npx tsx scripts/deploy.ts       # deploy SpendVault (set SPEND_VAULT in .env)
npx tsx scripts/fundvault.ts 500
npx tsx scripts/e2e.ts          # kill-switch loop on chain 97 (sends 13 txs on chain 97)
npm run app                     # web app at http://localhost:5173
node scripts/e2e-browser.ts <baseUrl> <local|hosted> [--dry] [--from <step>]   # browser run with an injected test wallet; Windows Node 24 (sends 10 txs on chain 97)
```

Use testnet-only keys. `.env` is gitignored.

## Documentation
- [PLAN](docs/PLAN.md) · [VERIFICATION](docs/VERIFICATION.md) · [ARCHITECTURE](docs/ARCHITECTURE.md)
- [CONFIDENTIALITY](docs/CONFIDENTIALITY.md) · [THREAT_MODEL](docs/THREAT_MODEL.md)
- [DEPLOYMENTS](docs/DEPLOYMENTS.md) · [HCU](docs/HCU.md) · [MAINNET](docs/MAINNET.md)

## License
The Clear BSD License (BSD-3-Clause-Clear), see [LICENSE](LICENSE). It matches the SPDX identifier in `contracts/SpendVault.sol`.
