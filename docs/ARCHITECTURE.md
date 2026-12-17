# Architecture

## Pieces
- `contracts/SpendVault.sol`: one vault per company. Owner is the company (two-step transferable), no upgrade. Holds cUSDCMock and keeps an encrypted `remaining` per agent.
- `agent/agent.ts`: encrypts the amount for the vault, calls `pay`, reads the `paymentId` from the receipt, decrypts `t`.
- `merchant/merchant.ts`: reads `paymentsOf(self)`, decrypts `t`, returns `deliver` only if `t == price`.
- `merchant/server.ts`: local `node:http` server (not hosted) that answers 402 and redeems a payment; the pure check is `merchant/decide.ts`. `agent/loop.ts` is a scripted agent: GET, 402, pay, retry; it stops using a merchant after its first refusal.
- `app/`: Vite + React. Pages: company console, merchant, public receipts, stranger demo. Browser wallet on chain 97.
- `scripts/`: `spike.ts` (SDK check), `fund.ts` (mint + wrap), `deploy.ts`, `fundvault.ts`, `e2e.ts` (kill-switch loop, now with freeze steps), `e2e402.ts` (402 flow). The updated e2e scripts have not been run on chain.

## Token
Registry pair on chain 97: USDCMock `0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc` (open `mint`), cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`).

## `pay` logic
1. `a = fromExternal(amount, proof)`
2. `inCap = le(a, remaining)`; `send = select(inCap and not frozen, a, 0)`; the new `frozen = frozen or not inCap`, granted to vault, owner and agent
3. `allowTransient(send, token)`, `t = token.confidentialTransfer(merchant, send)`
4. `remaining = remaining - t`, re-granting ACLs
5. Allow `t` to agent, owner and merchant; store the payment; emit `Paid` (also when `t = 0`)

An over-cap payment therefore freezes the (agent, merchant) pair until the owner calls `clearFreeze`. An underfunded vault makes the token return `t = 0`, so `remaining` stays unchanged and consistent.

## Data flow
Agent encrypts (bound to vault and agent address) -> `pay` -> vault clamps against `remaining` -> token moves `send` -> `t` is granted to agent, owner, merchant -> payment is indexed in vault storage -> merchant and agent user-decrypt through the relayer/KMS.

## 402 flow (x402-style custom scheme, local only)
`GET /resource` or `/premium` returns 402 with an x402-shaped body (`x402Version: 2`, `accepts: [{scheme: "confidential-exact", network: "eip155:97", asset, payTo, vault, amount, resource, nonce}]`) and a `PAYMENT-REQUIRED` header. The agent pays through the vault with memo = keccak256(nonce) and retries with `PAYMENT-SIGNATURE` (base64 `{paymentId, txHash, nonce}`). The nonce is never on chain (only its hash is, as the memo), so only the requester can present it; this stops anyone watching the public `Paid` events from submitting the payment first. The server requires the nonce to be outstanding, claims it with the paymentId before any await, and checks the `Paid` event in the receipt, memo == keccak256(nonce), the merchant, that the id is not redeemed, and that the decrypted amount equals the price. It is not the standard `exact` scheme because cUSDCMock (ERC-7984) has no EIP-3009 or Permit2. Replay protection is in memory: the redeemed set is lost on restart; outstanding nonces expire after 10 minutes and are capped at 1000 (when full, new 402s get 503 and nothing is evicted). The nonce and paymentId are restored on a failure before a ruling (RPC error, wrong memo, no `Paid` log) and burned after a ruling; a concurrent request for a paymentId being checked gets 409. The pure check is tested with `npx tsx merchant/decide.test.ts`, the nonce gating with `npx tsx merchant/server.test.ts` (no chain, throwaway env; run it from a directory without a `.env`). Not run against chain 97.

## Why a vault and not an operator approval
Zama's limited-operator primitive (OpenZeppelin PR #445) is unreleased and the deployed cUSDCMock does not have the 4-argument `setOperator`. The vault mirrors its semantics (cumulative encrypted allowance, clamp to zero, no revert) over the existing token. Claims about PR #445 are from docs/VERIFICATION.md.

## Test setup
Forge tests use `@fhevm/forge` and a local stand-in token (`test/mocks/MockConfidentialToken.sol`), not the real cUSDCMock. The real token is covered by the chain-97 e2e run, which has not been repeated for the freeze and ownership changes.
