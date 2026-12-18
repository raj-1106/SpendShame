# SpendShame - Verification

Date: 2026-12-15. Method: read-only. Sources: official docs, GitHub REST API, npm registry, free public BSC testnet RPC. Nothing was signed, sent, deployed, or minted. Labels: VERIFIED = checked against the cited source; UNVERIFIED = not yet checked; INFERRED = computed from verified inputs.

## GO / NO-GO
- Primitive = OZ PR #445 limited operator on existing cUSDCMock: **NO-GO** (unreleased; cUSDCMock lacks the selector).
- Primitive = own SpendVault mirroring PR #445 semantics on real cUSDCMock: **CONDITIONAL GO**. Conditions: Day-2 spike (Dec 16) and Day-4 kill switch (Dec 18 23:59 UTC) on chain 97.

## (a) OZ PR #445 "Amount based spending limits for ERC-7984 operators" - VERIFIED
Source: api.github.com/repos/OpenZeppelin/openzeppelin-confidential-contracts/pulls/445; registry.npmjs.org.
- Merged 2026-12-14T17:56:12Z, merge commit 112d889e57c2ffdda79ed3d809c12478034a12c5.
- Not in any release: npm `@openzeppelin/confidential-contracts` latest = dev = 0.5.3 (2026-08-10); CHANGELOG tops at 0.5.3.
- Master API: `setOperator(address operator, uint48 until, externalEuint64 limit, bytes inputProof)`; 2-arg `setOperator` removed; `isOperator` returns `(bool, euint64 limit)`, which breaks the ERC-7984 standard interface (per the PR's audit note).
- Semantics: the limit is a cumulative allowance. After a limited transfer, `limit = FHE.sub(limit, transferred)`. Over-limit: `amount = FHE.select(FHE.le(amount, limit), amount, 0)`, so 0 moves with no revert. `~bytes32(0)` = unlimited.
- ACL on the limit: `allowThis`, holder, operator. `OperatorSet` event carries the limit handle.
- Unaudited.

## (b) cUSDCMock on chain 97 - VERIFIED via read-only RPC
- cUSDCMock 0xbD875FBC6048461f703691793049Da082CeF9e78 is an ERC1967 proxy. EIP-1967 implementation slot -> impl 0xc2200ccdb8900a7678f0223528536332c2496795 (22346 bytes of code). UUPS (`upgradeToAndCall` present). Owner 0xe3c1b892ffc56d7653c7f9c76bc2d91aee768d17. Pausable.
- Registry 0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43 lists it as the only pair with USDCMock 0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc (has `mint(address,uint256)`; access control UNVERIFIED).
- Selector scan of impl:

| Function | Result |
|---|---|
| `setOperator(address,uint48)` | FOUND |
| `setOperator(address,uint48,bytes32,bytes)` (PR #445 limit) | NOT FOUND |
| `confidentialTransfer` (both overloads) | FOUND |
| `confidentialTransferFrom` (both overloads) | FOUND |
| `confidentialTransferAndCall` / `FromAndCall` variants | FOUND |
| `wrap(address,uint256)` | FOUND |
| `unwrap` (2 overloads) | FOUND |
| `finalizeUnwrap(bytes32,uint64,bytes)` | FOUND |
| `discloseEncryptedAmount` | FOUND |
| `confidentialBalanceOf` | FOUND |
| observer / limit functions | NOT FOUND |

- Conclusion: cUSDCMock does NOT have the limit feature.
- BscScan source check: UNVERIFIED (blocked, HTTP 403).

## (c) ERC7984 `_update` ACL and underfunding - VERIFIED (OZ master source)
- `_update` grants on `transferred`: `FHE.allow(transferred, from)`, `FHE.allow(transferred, to)`, `FHE.allowTransient(transferred, operator)`, `FHE.allowThis(transferred)`; emits `ConfidentialTransfer(from, to, transferred, memo)` even when the amount is 0.
- Consequence: the merchant (`to`) can user-decrypt `transferred` and sees 0 on denial. In the OZ operator path, the operator has only transient access on `transferred` and cannot decrypt it later; it can decrypt its limit.
- Underfunded holder: `tryDecrease` gives `transferred = 0`, no revert.
- UNVERIFIED: same `allow(to)` / `allow(from)` behavior on cUSDCMock's 0.5.x version (source check blocked).

## (d) Zama SDK - VERIFIED (docs.zama.org/protocol/sdk/guides/configuration.md, api-references/sdk/relayernode.md, zamasdk.md; github.com/zama-ai/sdk/pull/944)
- @zama-fhe/sdk 3.9.2, Node >= 22, exports `./node`; `node()` relayer drives @fhevm/sdk on the calling thread.
- `createConfig` from `@zama-fhe/sdk/viem` with `publicClient`, `walletClient` (viem `privateKeyToAccount`), storage `memoryStorage` / `asyncLocalStorage`; `transportKeyPairDerivationSecret` for headless persistence.
- `sdk.encrypt({ values: [{ value, type: "euint64" }], contractAddress, userAddress })` returns `{ encryptedValues, inputProof }`.
- `sdk.permits.grantPermit([contracts])`; `sdk.decryption.decryptValues([{ encryptedValue, contractAddress }])`; permit TTL 30 days.
- bscTestnet preset: id 97, relayer https://relayer.testnet.zama.org, gatewayChainId 10901, registry 0x84c5...; the SDK integration test runs BSC through `node()`.
- UNVERIFIED: live run on 97 from our machine; user-decrypt latency (undocumented; measure).

## (e) HCU and public decryption - VERIFIED (docs costs.md, hcu.md; api-reference/public-decryption.md)
- Limits: 20M HCU per tx, 5M depth.
- euint64 non-scalar: add 162k, sub 162k, ge 152k, le 149k, select 55k, eq 120k.
- MEASURED (local forge, mock token, 2026-12-18): `pay` 1,135,066 HCU, depth 595,000 (HCU.md). INFERRED earlier: limited `transferFrom` about 952k HCU, depth about 640k. Vault clamp adds about 366k on top of a token transfer (about 586k), so `pay` is about 0.95M HCU. Fine for single payments.
- Public decryption: `FHE.makePubliclyDecryptable` + SDK `decryptPublicValues` + `FHE.checkSignatures(handles, abiEncodedCleartexts, proof)`; no replay protection (needs own flag). Not used in the core design.

## (f) Chain 97 infrastructure and prior art
- Zama host contracts on 97 (VERIFIED: foundry/reference/chains-and-rpc.md; code present): ACL 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36, FHEVMExecutor 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08, InputVerifier 0xDd378841F0125656b97818d9d371e1027Df4c424, KMSVerifier 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB.
- ZamaBscConfig export in released @fhevm/solidity: UNVERIFIED.
- BSC testnet RPC measured Dec 15 (VERIFIED): about 0.45s blocks; `eth_getLogs` disabled (-32005) on 4 of 6 official endpoints; bsc-prebsc-dataseed 5000-block cap; publicnode 10000 with address filter; a range past head returns an error, not `[]`. Design consequence: merchant and agent read own tx receipts or the vault's on-chain index, not wide `getLogs`.
- Prior art (VERIFIED, repos read): MARC (github.com/Himess/marc-protocol): AI agent payment privacy, Sepolia, archived, 2-arg `setOperator`, no amount limits. KaJota AgentMandate (github.com/KaJota-inc/kajota-zama): encrypted cap clamped to 0, pool allowlist, velocity, expiry, kill switch; Sepolia; OZ 0.5.3 separate layer; targets pools, not merchants. Closest precedent. Differentiation: merchant-facing payment + delivery-gating receipt, BSC testnet, real registry token, PR #445-aligned semantics, honest leak budget.

## Pitch corrections
- Drop "silently" for merchants: the merchant decrypts `t = 0` and learns the payment failed; it never learns the cap or the remaining budget. Corrected line: "Overspending moves 0 with no revert; the merchant sees it was not paid and refuses delivery, but never learns the cap or what is left."
- "Remaining budget" means a cumulative allowance decremented by the actual transferred amount `t` (not the requested amount), so an underfunded vault does not consume allowance.

## Must-verify before building (UNVERIFIED only)
| # | Item | How | When |
|---|---|---|---|
| 1 | cUSDCMock 0.5.x `_update` grants `allow(to)` and `allow(from)` on `transferred` | Source via Sourcify/BscScan alternative; else observe on 97 (recipient decrypts; vault uses `t`) | Dec 16 |
| 2 | Vault can `FHE.allow(t, merchant/agent/owner)` and `FHE.sub(remaining, t)` | Forge test on a 0.5.3 mock, then `pay` tx on 97 | Dec 17-18 |
| 3 | SDK `node()` live on 97 from our machine (encrypt, transfer, user-decrypt) | `scripts/spike.ts` (keys/faucet/mint need yes) | Dec 16 |
| 4 | User-decrypt latency on 97 | Time 5+ decrypts in the spike | Dec 16 |
| 5 | ZamaBscConfig exported in released @fhevm/solidity | Inspect installed package; else hardcode host addresses from (f) | Dec 15-16 |
| 6 | USDCMock `mint` access control | Read-only `eth_call` simulation of `mint` from our address | Dec 15-16 |
| 7 | BscScan verification of cUSDCMock impl source | Retry or alternate source; record result | Dec 16 |
| 8 | @fhevm/forge supports `confidentialTransfer` to an external mock token | Minimal forge test | Dec 17 |
| 9 | Real HCU numbers for `pay`, `setAgent`, `withdraw` | Forge (if reported) + tx status/gas on 97; record in HCU.md | Dec 18-Jan 7 |
| 10 | Hackathon submission editability after first submit | Ask at office hours / rules page | Dec 22 |

## SpendVault source verification (run 2026-12-17)
Foundry `forge 1.8.3` (cae51ad458f6). Settings from `foundry.toml`: solc 0.8.27, optimizer 800 runs, evm cancun, `cbor_metadata = false`, `bytecode_hash = "none"`, so there is no metadata tail and Sourcify can report `match`, not `exact_match`. Constructor `(address,address)` encodes to `0x000000000000000000000000bd875fbc6048461f703691793049da082cef9e78000000000000000000000000e8fbad5d7d39768b672895cd3f77eca181d80c63`.

### Bytecode check (read-only, before submitting) - VERIFIED
`forge build`, then compared `out/SpendVault.sol/SpendVault.json` against chain 97 (RPC https://bsc-testnet.bnbchain.org).
- Creation: `bytecode.object` + encoded args equals the deploy tx input (0xf6c71e...8726) byte for byte (8666 bytes). Exact.
- Runtime: `deployedBytecode.object` vs `eth_getCode` (7765 bytes each) differs only inside the 6 immutable ranges in `immutableReferences` (the local artifact holds zeros there). With those ranges zeroed in both, they are equal. Match after masking immutables.

### Sourcify - DONE, status `match`
```bash
forge verify-contract --chain-id 97 --verifier sourcify --compiler-version 0.8.27 \
  --num-of-optimizations 800 --evm-version cancun \
  --constructor-args 0x000000000000000000000000bd875fbc6048461f703691793049da082cef9e78000000000000000000000000e8fbad5d7d39768b672895cd3f77eca181d80c63 \
  --watch 0x45a7838741959bc84cb7fd6bbc86b615fa41219f contracts/SpendVault.sol:SpendVault
```
- Result: `Contract successfully verified: Status: match`. Job b7c08688-a80a-4702-afab-084f7b1ff79e.
- API: https://sourcify.dev/server/v2/contract/97/0x45a7838741959bc84cb7fd6bbc86b615fa41219f returns `creationMatch: match`, `runtimeMatch: match`, `verifiedAt: 2026-12-17T11:16:33Z`. Add `?fields=sources` for the source text.
- Browser page: https://repo.sourcify.dev/97/0x45a7838741959bc84cb7fd6bbc86b615fa41219f (HTTP 200; it is a script-rendered page, so the API call above is the checked evidence).

### BscScan - VERIFIED (checked 2026-12-18)
- An Etherscan key was used and the submission via Etherscan V2 was accepted. `checkverifystatus` for GUID 5b1hauditehzvqzmxxg6yneiimwlihi4hal4ixsmtq5yzyc7jk returns "Already Verified".
- `getsourcecode` (Etherscan V2, chainid 97) for 0x45a7838741959bc84cb7fd6bbc86b615fa41219f returns ContractName SpendVault, CompilerVersion v0.8.27+commit.40a35a09, with source.
- Explorer: https://testnet.bscscan.com/address/0x45a7838741959bc84cb7fd6bbc86b615fa41219f#code
- Sourcify is unchanged (`match`, above).
- To reproduce (needs your own key as `ETHERSCAN_API_KEY` in `.env`):
```bash
set -a; . ./.env; set +a
forge verify-contract --watch --chain-id 97 --verifier etherscan \
  --verifier-url "https://api.etherscan.io/v2/api?chainid=97" \
  --etherscan-api-key "$ETHERSCAN_API_KEY" \
  --compiler-version 0.8.27 --num-of-optimizations 800 --evm-version cancun \
  --constructor-args 0x000000000000000000000000bd875fbc6048461f703691793049da082cef9e78000000000000000000000000e8fbad5d7d39768b672895cd3f77eca181d80c63 \
  0x45a7838741959bc84cb7fd6bbc86b615fa41219f contracts/SpendVault.sol:SpendVault
```

## CI
Workflow `ci` (job `check`) succeeded on runs [50122035971](https://github.com/raj-1106/SpendShame/actions/runs/50122035971), [50061446216](https://github.com/raj-1106/SpendShame/actions/runs/50061446216), [50045500354](https://github.com/raj-1106/SpendShame/actions/runs/50045500354), [50038671327](https://github.com/raj-1106/SpendShame/actions/runs/50038671327) (re-checked via the GitHub API on 2026-12-18; 50122035971 is the newest). Earlier run [50037971384](https://github.com/raj-1106/SpendShame/actions/runs/50037971384) failed on `actions/checkout` for a SHA-256 object-format repo; fixed with `GIT_DEFAULT_HASH: sha256`.
