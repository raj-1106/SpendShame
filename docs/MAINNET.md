# Path to mainnet

Not mainnet-ready. This lists what would have to change.

1. **Audit.** SpendVault and its reference semantics are unaudited. An audit is a precondition.
2. **Token.** Use the production registry pair on BSC mainnet. Whether a confidential USDT/USDC wrapper exists on BSC mainnet is unverified. cUSDCMock is a UUPS proxy that Zama's owner can upgrade or pause.
3. **Native limited operator.** When OpenZeppelin PR #445 ships in a release and registry tokens upgrade to it, the vault becomes unnecessary. The agent would spend through the token directly, with no custody. Migration keeps the same semantics (cumulative encrypted allowance, clamp to zero). This is a stretch goal and not built.
4. **Key custody.** Agent keys in an HSM or KMS, short expiry, rotation. The company's owner key behind a multisig.
5. **Pagination.** `paymentsOf` and `paymentsBy` are unpaginated arrays, fine for a demo, a gas and RPC risk at scale. Add pagination or event indexing.
6. **Memo enforcement.** Consider enforcing hashed memos at the application layer.
7. **Per-merchant rate limit and auditor view.** Planned, not built.
8. **Relayer / KMS dependence.** Payments work without them but nobody can decrypt; plan for downtime and monitoring.
9. **Costs.** A `pay` used about 1.0M gas on testnet. Mainnet cost depends on gas price and Zama's fee model, which is not verified here.
