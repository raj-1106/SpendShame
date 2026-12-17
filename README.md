<div align="center">

# SpendShame

**Give an AI agent a confidential spend limit. Merchants get paid and never learn the cap.**

A limited-spender vault over a confidential stablecoin on BSC testnet, built on Zama FHEVM. The company funds a vault and sets an encrypted cap per agent. The agent pays merchants; an over-cap payment moves 0 and does not revert, so nobody can probe the cap.

**Live app: https://spend-shame.vercel.app/** (BSC testnet, needs a browser wallet)

</div>

## What it is

**The problem.** An autonomous agent with a payment key is a blank cheque. Public on-chain limits reveal a company's budget to every merchant and competitor, and a limit that reverts when exceeded lets anyone binary-search it.

**The solution.** `SpendVault` holds the real registry token cUSDCMock. Each agent has an encrypted `remaining` budget. A payment is clamped against it under encryption: within budget, money moves; over budget, 0 moves and the transaction still succeeds. The merchant decrypts what it actually received and delivers only if paid in full.

## How it works

**Encrypted cap.** The company encrypts a cap and calls `setAgent`. Only the company and that agent can decrypt it.

**Clamp, don't revert.** `pay` computes `send = remaining >= amount ? amount : 0` on ciphertexts, transfers `send`, and subtracts what was actually transferred. Merchants see only one bit per payment: paid or refused.

**Freeze after a refusal (local only, not run on chain).** In the source, an over-cap payment sets an encrypted per-(agent, merchant) flag; later payments by that agent to that merchant send 0 until the owner calls `clearFreeze`. Underfunded and zero-amount payments do not freeze, and nothing reverts. The deployed vault is an older build without this.

**Delivery-gating receipt.** The vault grants the transferred amount to the agent, the company and the merchant. The merchant decrypts it and delivers only if it equals the price. A public receipt page shows that payments happened (who, to whom, block, memo hash) and never amounts.

## Screenshots

Live data on BSC testnet (chain 97), test accounts only.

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
| SpendVault deployed (current: hashed memos, recipient allowlist) | [0x5e574a87c317613aa0ec1d3883f09324129f1dd9](https://testnet.bscscan.com/address/0x5e574a87c317613aa0ec1d3883f09324129f1dd9), deploy tx [0x684e0a…6a36](https://testnet.bscscan.com/tx/0x684e0a8c17056c94cb807b573c22bec8d44cef881e7692474575848c72697a36), with a per-agent recipient allowlist. Earlier vaults without the allowlist are kept in [DEPLOYMENTS](docs/DEPLOYMENTS.md) |
| Real registry token | cUSDCMock [0xbD875F…9e78](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Encrypted cap set | [setAgent tx](https://testnet.bscscan.com/tx/0x51ffab7b29bdcf96ab2fec8c1d18ffc26e997d900c5bf8456ff943389552a526) |
| Under-cap payment: merchant decrypts 40, delivers | [pay tx](https://testnet.bscscan.com/tx/0x2cdc1aafda46bc9d1d7f4e48e9f866d4adcdc3e5281072e92f9596c8e69430e6) |
| Over-cap payment: 0 moved, no revert, merchant refuses | [pay tx](https://testnet.bscscan.com/tx/0xc31e0111a22288d36a919103bb055b7dbaf294b91cec430b80f49581c3234efa) |
| Re-run with hashed memo: pay 40 under cap, memo is keccak256("order-1") | [pay tx](https://testnet.bscscan.com/tx/0x27f298bde224d0beb6dcb620ebc0613dca95b4024f2b4218804847328c81cc79); over-cap re-run: [pay tx](https://testnet.bscscan.com/tx/0x8d123dd848b5c8af716b3ef9e2bda380afeb8a54388e9878d4e73a3220f31f7d) |
| Owner decrypts vault balance = 520 via `allowOwnerBalance` | [allowOwnerBalance tx](https://testnet.bscscan.com/tx/0x90f644627b6e473cfe92466e8c62890f1a40866a2ab8ba63c952f64250d15d61) |
| Underfunded case: cap 5000, pay 620 > balance 520 moves 0 (t == 0), remaining unchanged, merchant refuses | [setAgent tx](https://testnet.bscscan.com/tx/0xb498bf7892c93ba023973e49a86a3636b658300c8af17d6a686b2dc86f05ac9c), [pay tx](https://testnet.bscscan.com/tx/0x4ddd28476a94aa4d3b18acf4cc4dd157b6321153f92750b6a065bb405c5254c5) |
| Stranger cannot decrypt | Refused live ("not entitled to decrypt"); see [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md) |
| Current vault, e2e with the allowlist: allowRecipient, pay 40, over-cap pay 80 moves 0, underfunded moves 0 | [allowRecipient tx](https://testnet.bscscan.com/tx/0x98a0e3eabe4a5813f7ce7611d8887127732cd47af75ae219156c9d81a22d2294), [pay 40](https://testnet.bscscan.com/tx/0x49c8fd467f12b105f8ed78dd08aeede5ca75b7b9e0080d34d56ca0e89151a3ce), [pay 80](https://testnet.bscscan.com/tx/0x02e25af7b6188ef91007780ddbd9ffad1403d99739fb452bd2d9087f5cf1f1e5) |
| Unit and attack tests | 33 forge tests pass locally in [test/SpendVault.t.sol](test/SpendVault.t.sol), against a local stand-in token (they cover freeze and two-step ownership, which the deployed vault lacks). A manual check of 5 mutations of the freeze, ACL and `onlyOwner` logic found each caught by at least one test |
| 402 merchant server and scripted agent (local only, not hosted, not run on chain) | [merchant/server.ts](merchant/server.ts) answers 402 with an x402-style custom scheme (`confidential-exact`) and redeems on a receipt check; [agent/loop.ts](agent/loop.ts) drives it. `npx tsx merchant/decide.test.ts` and `npx tsx merchant/server.test.ts` (no chain, throwaway env; run from a directory without a `.env`) pass locally |
| Web app | Hosted at https://spend-shame.vercel.app/ (HTTP 200, current bundle checked from outside). Pages: company console, agent, merchant, public receipts, stranger demo. Wallet flows on the hosted site have not been exercised yet |

All hashes and the step-by-step table are in [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md). The kill-switch loop is reproducible with `scripts/e2e.ts`.

### Not done yet
- The current contract (freeze, `clearFreeze`, two-step ownership) is not deployed; the live vault above is the older build. The updated `scripts/e2e.ts` (14 txs) and `scripts/e2e402.ts` have not been run on chain.
- The CI workflow in `.github/workflows/ci.yml` has never run.
- BscScan source verification has not been run (steps in [docs/VERIFICATION.md](docs/VERIFICATION.md)).
- The 402 server keeps redeemed ids and nonces in memory only (a restart forgets the redeemed set; outstanding nonces expire after 10 minutes and are capped at 1000). The payer must present the nonce, which is never on chain, so watchers of `Paid` events cannot redeem a payment.
- Handles granted before an ownership transfer stay readable by the old owner.
- No demo video.
- The hosted app loads, but wallet flows (connect, encrypt, pay, decrypt) have not been exercised on it; the Deploy vault button, the Agent page and the allow/revoke merchant buttons are untested in a browser.
- HCU is inferred, not measured (see [docs/HCU.md](docs/HCU.md)). The new `pay` costs about 25% more gas at max in the local mock-FHEVM report; that is not HCU.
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
- Merchants learn one bit per payment (paid or refused). An agent that stops paying a merchant also leaks. A merchant can still infer a refusal or freeze, because underfunded and frozen both decrypt to 0.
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
forge test                      # 33 tests, local cleartext stack
cp .env.example .env            # fill RPC URL and three testnet keys
npx tsx scripts/fund.ts 1000    # mint USDCMock + wrap to cUSDCMock (company key)
npx tsx scripts/deploy.ts       # deploy SpendVault (set SPEND_VAULT in .env)
npx tsx scripts/fundvault.ts 500
npx tsx scripts/e2e.ts          # kill-switch loop on chain 97 (sends 14 txs; not run since the freeze steps were added)
npm run app                     # web app at http://localhost:5173
```

Use testnet-only keys. `.env` is gitignored.

## Documentation
- [PLAN](docs/PLAN.md) · [VERIFICATION](docs/VERIFICATION.md) · [ARCHITECTURE](docs/ARCHITECTURE.md)
- [CONFIDENTIALITY](docs/CONFIDENTIALITY.md) · [THREAT_MODEL](docs/THREAT_MODEL.md)
- [DEPLOYMENTS](docs/DEPLOYMENTS.md) · [HCU](docs/HCU.md) · [MAINNET](docs/MAINNET.md)

## License
The Clear BSD License (BSD-3-Clause-Clear), see [LICENSE](LICENSE). It matches the SPDX identifier in `contracts/SpendVault.sol`.
