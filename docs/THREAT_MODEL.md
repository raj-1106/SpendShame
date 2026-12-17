# Threat model

SpendVault and the reference semantics it follows are unaudited. This is a testnet demo.

| Threat | Mitigation | Residual |
|---|---|---|
| Stolen agent key | Loss is bounded by `remaining`, `until` and the owner's `revokeAgent`. | Mainnet needs HSM/KMS key custody, short expiry and rotation. |
| Merchant probing: raising prices to binary-search `remaining` | The agent stops using a merchant after its first refusal; the price is committed off-chain before paying. A per-merchant rate limit is planned (not built). | About one bit per merchant. |
| Hijacked agent sends the budget to its own wallet | `pay` reverts unless the owner allowlisted that recipient for that agent (cleartext check, before any FHE work). Allow and revoke are owner-only and instant; the contract has no timelock. Tested. | A hijacked agent can still pay allowlisted merchants up to its cap. A stolen owner key can allowlist anything. |
| Probing the cap through reverts | Over-cap payments transfer 0 and do not revert. | None through reverts. Merchants still see the paid-or-refused bit. |
| Replaying an encrypted input | The input proof is bound to the vault and `msg.sender`; another sender reusing it fails (tested). Replaying the agent's own transaction is a normal payment bounded by `remaining`. | None beyond the cap. |
| Custody risk | The vault is immutable, with no upgrade path. Only the owner can `withdraw`. | The vault holds real funds on mainnet; needs an audit. |
| Silent zero from an underfunded vault | `t = 0` and `remaining` is unchanged. The company can check balance through `allowOwnerBalance`. | Looks like a denial to the merchant. |
| Relayer / KMS downtime | Payments still execute, but nobody can decrypt, so delivery stalls (a safe failure). | KMS trust is out of scope. |
| Dependency: cUSDCMock | It is a UUPS proxy that Zama's owner can upgrade or pause; a pause blocks all payments. | Documented dependency. |
| Cleartext memo | Memo is a 32-byte hash by convention. Two early test payments used cleartext memos; the e2e script now hashes. | The contract does not enforce hashing. |
| Reentrancy / event ordering | The token is a trusted registry contract with no recipient callback in `confidentialTransfer`. `forge build` lints "event after external call". | Not independently reviewed. |
