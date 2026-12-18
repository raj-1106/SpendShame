# HCU and gas

Limits: 20M HCU per transaction, 5M depth (Zama docs, see VERIFICATION.md).

## Measured HCU (local forge, `test_payHCU`)

`@fhevm/forge` meters HCU on the stacks it deploys (Zama docs: Measure HCU). `test_payHCU` in test/SpendVault.t.sol reads `lastHCU()` around one `vault.pay`:

| `pay` branch | Transaction HCU | Depth (maxHandle) |
|---|---|---|
| first in-cap payment to a merchant | 1,135,162 | 595,000 |
| later in-cap payment | 1,135,066 | 595,000 |
| over-cap (refused, freezes the pair) | 1,135,066 | 595,000 |
| in-cap but frozen | 1,135,066 | 595,000 |

About 5.7% of the 20M transaction cap and 12% of the 5M depth cap. The branches cost the same HCU, as expected: the vault computes every branch on encrypted values. The 96 HCU extra on the first call is a one-off in that sample.

Limits of this measurement: it runs on the local cleartext stack, not on chain 97 (the meter reverts elsewhere), and the token is the test mock, not the real cUSDCMock. So the figure is the vault plus a mock transfer. The real token's transfer may cost more or less. The earlier inference (about 0.95M, depth about 640k, from the documented per-op costs) is in the same range. HCU on the live chain was not read.

The table below is the earlier inference, kept for the other functions.

| Function | Inferred HCU (superseded for `pay` by the measurement above) | Measured gas on chain 97 | Tx |
|---|---|---|---|
| `pay` (token transfer ~586k + clamp ~366k) | ~0.95M (depth ~640k) | 1,003,239 (pay 40), 966,350 (pay 80, over cap) | see DEPLOYMENTS.md |
| `setAgent` | not inferred | 358,466 | 0x51ffab7b... |
| Vault deploy | n/a | 1,393,117 | 0xca84efef... |
| Fund vault (plain confidentialTransfer) | n/a | 581,890 | 0x8ddd7456... |
| `withdraw` | not inferred | not run on chain 97 | n/a |

All of these transactions succeeded, so they stayed under the limits. The clamp computes both sides, and in the measured samples gas differs by position in the epoch, not by outcome (next section).

Forge gas figures (test/SpendVault.t.sol) are on a local cleartext stack and are not comparable with chain gas or HCU.

## Freeze change, forge gas report (mock FHEVM, not HCU)
Local forge runs, 36 tests, epoch-based freeze:

| Function | Before freeze (19 tests) | Epoch freeze (36 tests) |
|---|---|---|
| `pay` | min 27,468 / avg 587,600 / max 835,629 (20 calls) | min 27,456 / avg 942,761 / median 1,099,942 / max 1,105,572 (previous build max 1,044,058) |
| `setAgent` | not recorded | avg 173,694 / max 182,056 |
| `test_underCapPaymentMovesFunds` (whole test) | not recorded | about 1,367,910 (previous 1,306,020) |
| `transferOwnership` | n/a | max 47,725 |
| `acceptOwnership` | n/a | max 33,113 |

There is no `clearFreeze` row: the function was removed, and `setAgent` clears freezes by bumping the epoch. Averages and medians are not like-for-like with earlier runs because the test mix changed. HCU for the new `pay` is measured above.

## Measured gas on chain 97, current vault 0x45a7838741959bc84cb7fd6bbc86b615fa41219f
| Payment | Position | Moved | Gas used | Tx |
|---|---|---|---|---|
| 2 | first ever to this merchant | 40 | 1,226,626 | 0xcd5864da… |
| 3 | 2nd in the first epoch | 0 (over cap) | 1,163,367 | 0x15f37075… |
| 6 | first after setAgent(5000) | 0 (underfunded) | 1,180,914 | 0x3a564484… |
| 6b | 2nd in that epoch | 0 (frozen) | 1,163,355 | 0xd7a2bddd… |
| 7a | first after setAgent(100) | 0 (over cap) | 1,180,938 | 0x938e0096… |
| 7b | 2nd in that epoch | 0 (frozen) | 1,163,363 | 0x02e8e56f… |
| 7d | first after setAgent(100) | 40 | 1,180,926 | 0x77b77bba… |

Reading: the first payment ever to a merchant costs about 46k more. Otherwise gas falls into two groups, about 1,180.9k and about 1,163.4k (a difference of about 17.5k, 1.5%). In these seven samples the group follows the position (first payment to the merchant after a `setAgent`, versus a later one) and not the outcome: moved 40 and moved 0 appear in both groups. The likely cause is the cleartext epoch write in `pay` (`fz.epoch = ag.epoch`, SpendVault.sol:142): the first payment in a new epoch changes the stored value, later ones rewrite the same value, and the first costs more storage gas (inferred from the code, not verified on chain). Consequence: gas can reveal that an epoch just started for a pair, which is already public through `setAgent`. The sample is small and HCU is still not measured. Deploy of the current vault: 1,832,505 gas.
