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

Forge gas figures (test/SpendVault.t.sol) are on a local cleartext stack and are not comparable with chain gas or HCU.

## Freeze change, forge gas report (mock FHEVM, not HCU)
| Function | Before (19 tests) | After (33 tests) |
|---|---|---|
| `pay` | min 27,468 / avg 587,600 / max 835,629 (20 calls) | min 27,468 / avg 856,451 / max 1,044,058 (37 calls) |
| `clearFreeze` | n/a | avg 101,179 / max 186,506 |
| `transferOwnership` | n/a | max 47,725 |
| `acceptOwnership` | n/a | max 33,091 |

The `pay` max rose about 208k (about 25%) from the extra `and`, `not`, `or` and the flag ACL grants. The averages are not like-for-like because the test mix changed. HCU for the new `pay` was not measured or inferred.
