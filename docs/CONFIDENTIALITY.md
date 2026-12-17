# Confidentiality design

What is encrypted, who can decrypt it, and what still leaks. Encryption is Zama FHEVM on BSC testnet (chain 97). Access is controlled by on-chain ACL grants made inside `SpendVault`.

## Who sees what
| Data item | Company | Agent | Merchant | Public | Leak and mitigation |
|---|---|---|---|---|---|
| Cap (initial limit) | Decrypt | Decrypt (own) | No | No | A successful payment tells the merchant cap >= price. Accepted. |
| Remaining budget | Decrypt | Decrypt (own) | No | No | One bit per payment (a refusal means remaining < price). See merchant probing in THREAT_MODEL.md. |
| Requested amount | No (only `t`) | Knows (plaintext) | No | No | None. |
| Transferred `t` (what was actually paid) | Decrypt | Decrypt (own) | Decrypt (own incoming) | No | The handle and the `Paid` event are public; the value is not. |
| Vault balance | Decrypt via `allowOwnerBalance` | No | No | No | An underfunded vault shows up as `t = 0`, indistinguishable from over-cap to the merchant. |
| Freeze flag (per agent and merchant) | Decrypt | Decrypt | No | No | Encrypted `ebool`; `frozenOf` returns the flag for the agent's current epoch, else the zero handle (not frozen). Old-epoch handles stay decryptable by the owner and agent but are ignored. The merchant learns paid-vs-refused for its first refusal (it decrypts `t` = 0) and can infer a freeze when later payments also move 0. It cannot tell over-cap from an underfunded vault (both 0, both freeze). |
| Order price | Off-chain | Knows | Knows | No | Kept off-chain. |
| Memo | Hash | Hash | Hash + preimage | Hash only | Must be a hash. A cleartext memo leaks the order. |
| Addresses, timing, count, agent-to-merchant graph | Yes | Yes | Own payments | Yes | Inherent to a public chain. |
| Expiry `until`, active flag | Yes | Yes | Readable | Readable | Cleartext by design; an expired or revoked agent reverts publicly. |
| An agent stops paying a merchant | Yes | Yes | Infers | Infers | Behavioral leak of a failure. Accepted. |
| Merchant cash-out (unwrap) | n/a | n/a | Yes | Yes | Cash-out is public. |

## ACL grants made by the vault
- `setAgent`: the cap handle is allowed to the vault, the owner and the agent.
- `pay`: the new `remaining` handle is allowed to the vault, the owner and the agent. The `t` handle is allowed to the agent, the owner and the merchant (the merchant grant is explicit, not left to the token's internals).
- `pay` (freeze): the new freeze flag is allowed to the vault, the owner and the agent, not the merchant. After every `pay` the flag is `oldFlag OR (amount != 0 AND transferred == 0)`, so an over-cap refusal and an underfunded vault (token returns 0) both set it; a zero amount does not, and a frozen pair stays frozen. The flag is honoured only if written in the agent's current epoch (cleartext compare); `setAgent` bumps the epoch, so calling it again clears all of that agent's merchant freezes with no per-pair transaction, and that is the only way to clear. No reverts on the refused or frozen path. The old `clearFreeze` function and `FreezeCleared` event, whose calldata revealed that an agent hit its cap at a merchant, were removed. `setAgent` calls are public: observers see that the agent was re-capped, not why. The merchant's probing of vault balance is bounded by the freeze (one zero result per merchant per epoch), not eliminated by the contract alone.
- `allowOwnerBalance`: grants the owner the vault's current balance handle. Every transfer creates a new handle, so this grant goes stale after each payment and must be repeated.

## Ownership transfer and old grants
Ownership is two-step (`transferOwnership`, `acceptOwnership`). The vault does not re-grant existing handles, so the old owner can still decrypt anything granted before the transfer. The new owner gets access only through later writes (`pay`, `setAgent`) and `allowOwnerBalance`. There is no mitigation for existing handles if the old owner is compromised.

## Over-cap payments do not revert
An over-cap payment moves 0 and the transaction succeeds. A revert would let anyone binary-search the cap by trying amounts. The agent and merchant both learn the outcome by decrypting `t`.

## Evidence
- Live on chain 97 (docs/DEPLOYMENTS.md): the merchant decrypts `t == 40` for the under-cap payment and `t == 0` for the over-cap payment; a random stranger key is refused ("not entitled to decrypt ... needs an on-chain ACL grant").
- Forge tests check ACLs with the ACL contract's `isAllowed` (merchant yes on `t`, no on `remaining`; other agent no; stranger no).
- The owner's vault balance decrypt is shown live (balance 520 via `allowOwnerBalance`, see docs/DEPLOYMENTS.md).
- Not yet shown live: that the merchant cannot decrypt `remaining`.
- The epoch-based freeze and two-step ownership are covered by forge tests only (36 pass, mock FHEVM). The freeze also ran on chain 97 (e2e on `0x45a7838741959bc84cb7fd6bbc86b615fa41219f`, see DEPLOYMENTS); ownership transfer did not.
