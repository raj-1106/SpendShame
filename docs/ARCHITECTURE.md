# Architecture

## Pieces
- `contracts/SpendVault.sol`: one vault per company. Owner is the company (two-step transferable), no upgrade. Holds cUSDCMock and keeps an encrypted `remaining` per agent.
- `agent/agent.ts`: encrypts the amount for the vault, calls `pay`, reads the `paymentId` from the receipt, decrypts `t`.
- `merchant/merchant.ts`: reads `paymentsOf(self)`, decrypts `t`, returns `deliver` only if `t == price`.
- `merchant/server.ts`: local `node:http` server (not hosted) that answers 402 and redeems a payment; the pure check is `merchant/decide.ts`. `agent/loop.ts` is a scripted agent: GET, 402, pay, retry; it stops using a merchant after its first refusal.
- `app/`: Vite + React. Pages: company console, merchant, public receipts, stranger demo. Browser wallet on chain 97.
- `scripts/`: `spike.ts` (SDK check), `fund.ts` (mint + wrap), `deploy.ts`, `fundvault.ts`, `e2e.ts` (kill-switch loop with freeze steps, 13 txs), `e2e402.ts` (402 flow, 6 txs). Both target the new build and have not been run on chain.

## Token
Registry pair on chain 97: USDCMock `0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc` (open `mint`), cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`).

## `pay` logic
1. `a = fromExternal(amount, proof)`
2. `fr` = the stored freeze flag if it was written in the agent's current epoch, else false; `send = select(le(a, remaining) and not fr, a, 0)`
3. `allowTransient(send, token)`, `t = token.confidentialTransfer(merchant, send)`
4. New flag `= fr or (a != 0 and t == 0)`, granted to vault, owner and agent (not the merchant); `remaining = remaining - t`, re-granting ACLs
5. Allow `t` to agent, owner and merchant; store the payment; emit `Paid` (also when `t = 0`)

A non-zero payment that moves 0 therefore freezes the (agent, merchant) pair. That covers an over-cap refusal and an underfunded vault (the token returns `t = 0`, so `remaining` stays unchanged and consistent). Each agent has a `uint64` epoch that `setAgent` bumps; a flag from an older epoch is ignored, so calling `setAgent` again clears every merchant freeze for that agent at once. There is no per-pair clear. Local source and forge tests only, not deployed.

## Data flow
Agent encrypts (bound to vault and agent address) -> `pay` -> vault clamps against `remaining` -> token moves `send` -> `t` is granted to agent, owner, merchant -> payment is indexed in vault storage -> merchant and agent user-decrypt through the relayer/KMS.

## 402 flow (x402-style custom scheme, local only)
`GET /resource` or `/premium` returns 402 with an x402-shaped body (`x402Version: 2`, `accepts: [{scheme: "confidential-exact", network: "eip155:97", asset, payTo, vault, amount, resource, nonce}]`) and a `PAYMENT-REQUIRED` header. The agent pays through the vault with memo = keccak256(nonce) and retries with `PAYMENT-SIGNATURE` (base64 `{paymentId, txHash, nonce}`). The nonce is never on chain (only its hash is, as the memo), so only the requester can present it; this stops anyone watching the public `Paid` events from submitting the payment first. The server requires the nonce to be outstanding, claims it before any await, and checks the `Paid` event in the receipt, memo == keccak256(nonce), the merchant, that the id is not redeemed (checked after the memo/nonce match), and that the decrypted amount equals the price. It is not the standard `exact` scheme because cUSDCMock (ERC-7984) has no EIP-3009 or Permit2. Replay protection is in memory: the redeemed set is lost on restart; outstanding nonces expire after 10 minutes and are capped at 1000 (when full, new 402s get 503 and nothing is evicted). The nonce is restored on a failure before a ruling (RPC error, wrong memo, no `Paid` log) and burned after a ruling; a concurrent request with a nonce being checked gets 409. The in-progress lock is keyed by the secret nonce, not the public paymentId, so someone pairing their own nonce with a victim's paymentId cannot block the victim; a paymentId is still delivered at most once, and `agent/loop.ts` retries a 409 up to 3 times with a 1s delay. The pure check is tested with `npx tsx merchant/decide.test.ts`, the nonce gating and the lock with `npx tsx merchant/server.test.ts` (no chain, throwaway env, RPC unreachable so the 200 path is not exercised; run it from a directory without a `.env`). Not run against chain 97.

## Why a vault and not an operator approval
Zama's limited-operator primitive (OpenZeppelin PR #445) is unreleased and the deployed cUSDCMock does not have the 4-argument `setOperator`. The vault mirrors its semantics (cumulative encrypted allowance, clamp to zero, no revert) over the existing token. Claims about PR #445 are from docs/VERIFICATION.md.

## Test setup
Forge tests use `@fhevm/forge` and a local stand-in token (`test/mocks/MockConfidentialToken.sol`), not the real cUSDCMock. The real token is covered by the chain-97 e2e run, which was repeated for the epoch freeze on the current vault but not for ownership transfer (37 forge tests pass locally with mock FHEVM).
