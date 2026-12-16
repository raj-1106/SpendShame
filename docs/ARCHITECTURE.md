# Architecture

## Pieces
- `contracts/SpendVault.sol`: one vault per company. Owner is the company, immutable, no upgrade. Holds cUSDCMock and keeps an encrypted `remaining` per agent.
- `agent/agent.ts`: encrypts the amount for the vault, calls `pay`, reads the `paymentId` from the receipt, decrypts `t`.
- `merchant/merchant.ts`: reads `paymentsOf(self)`, decrypts `t`, returns `deliver` only if `t == price`.
- `app/`: Vite + React. Pages: company console, merchant, public receipts, stranger demo. Browser wallet on chain 97.
- `scripts/`: `spike.ts` (SDK check), `fund.ts` (mint + wrap), `deploy.ts`, `fundvault.ts`, `e2e.ts` (kill-switch loop).

## Token
Registry pair on chain 97: USDCMock `0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc` (open `mint`), cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`).

## `pay` logic
1. `a = fromExternal(amount, proof)`
2. `send = select(le(a, remaining), a, 0)`
3. `allowTransient(send, token)`, `t = token.confidentialTransfer(merchant, send)`
4. `remaining = remaining - t`, re-granting ACLs
5. Allow `t` to agent, owner and merchant; store the payment; emit `Paid` (also when `t = 0`)

An underfunded vault makes the token return `t = 0`, so `remaining` stays unchanged and consistent.

## Data flow
Agent encrypts (bound to vault and agent address) -> `pay` -> vault clamps against `remaining` -> token moves `send` -> `t` is granted to agent, owner, merchant -> payment is indexed in vault storage -> merchant and agent user-decrypt through the relayer/KMS.

## Why a vault and not an operator approval
Zama's limited-operator primitive (OpenZeppelin PR #445) is unreleased and the deployed cUSDCMock does not have the 4-argument `setOperator`. The vault mirrors its semantics (cumulative encrypted allowance, clamp to zero, no revert) over the existing token. Claims about PR #445 are from docs/VERIFICATION.md.

## Test setup
Forge tests use `@fhevm/forge` and a local stand-in token (`test/mocks/MockConfidentialToken.sol`), not the real cUSDCMock. The real token is covered by the chain-97 e2e run.
