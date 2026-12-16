# HCU and gas

Limits: 20M HCU per transaction, 5M depth (Zama docs, see VERIFICATION.md).

HCU is **not measured** here. The figures below are inferred from the documented per-op costs.

| Function | Inferred HCU | Measured gas on chain 97 | Tx |
|---|---|---|---|
| `pay` (token transfer ~586k + clamp ~366k) | ~0.95M (depth ~640k) | 1,003,239 (pay 40), 966,350 (pay 80, over cap) | see DEPLOYMENTS.md |
| `setAgent` | not inferred | 358,466 | 0x51ffab7b... |
| Vault deploy | n/a | 1,393,117 | 0xca84efef... |
| Fund vault (plain confidentialTransfer) | n/a | 581,890 | 0x8ddd7456... |
| `withdraw` | not inferred | not run on chain 97 | n/a |

All of these transactions succeeded, so they stayed under the limits. Both `pay` branches cost about the same gas, because the clamp computes both sides.

Forge gas figures (test/SpendVault.t.sol) are on a local cleartext stack and are not comparable.
