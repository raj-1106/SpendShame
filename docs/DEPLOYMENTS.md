# Deployments (BSC testnet, chain 97)

| Item | Address / tx | Notes |
|---|---|---|
| Company / vault owner | 0xe8FbAD5d7D39768b672895cd3f77eCA181d80c63 | |
| Agent | 0x747FcB605AdB71A31e5D6e31b9220569c920143d | |
| Merchant | 0x04C8d3F3230424A1bC92eac06266c1ffA02848Ca | |
| USDCMock | 0xf468c93b4f9c5fc72698d0674b7c5c61ced124dc | open `mint` |
| cUSDCMock | 0xbD875FBC6048461f703691793049Da082CeF9e78 | registry token |
| Unstick nonce 0 (self-transfer) | 0xa6bd33b07d6ef0348e4fc6c6e549e0a5f37dc25a7165e4f4a79361fa4a6280cb | block 0x8de520c |
| Mint 1000 USDCMock | 0x7cc31785633d5239a3bd0f70b8df89a69e6ca36046f82cd89ea431b085940bd2 | block 0x8de521e |
| Shield 1000 into cUSDCMock | 0x8b9bd477e7b21fde2f206ad7424c2cd700a488331008b44a815ac23f3a1bda63 | block 148788204 |
| SpendVault deploy | 0xca84efef41301ed5d739ba7d9416bdaa46cac57be5a3c83e45040316e24d6a55 | vault 0x4300e9de784932d7fd1ee9d99d05bd757be137a9, block 148788544 |
| Fund vault 500 cUSDCMock | 0x8ddd74560c13ad1081eb6d00c6fb97141841c9bf67425c860c3a3ed30207754c | plain confidentialTransfer |

## Kill-switch loop (steps 1-4), run 2026-12-16 with `npx tsx scripts/e2e.ts`
| Step | Tx | Observed |
|---|---|---|
| 1 setAgent (encrypted cap 100) | 0x51ffab7b29bdcf96ab2fec8c1d18ffc26e997d900c5bf8456ff943389552a526 | success; agent decrypts cap == 100 |
| 2 pay 40 (under cap) | 0x2cdc1aafda46bc9d1d7f4e48e9f866d4adcdc3e5281072e92f9596c8e69430e6 | paymentId 0; merchant and agent decrypt t == 40; remaining 60 |
| 3 pay 80 (over remaining 60) | 0xc31e0111a22288d36a919103bb055b7dbaf294b91cec430b80f49581c3234efa | paymentId 1; status success (no revert) |
| 4 merchant / agent decrypt | n/a | t == 0; merchant refuses; remaining unchanged (60) |
| Stranger decrypt of t | n/a | refused: "not entitled to decrypt ... needs an on-chain ACL grant" |

All 11 checks printed PASS. Vault funding balance was not decrypted (needs `allowOwnerBalance`).

## Company console (browser wallet, company account), 2026-12-16
| Action | Tx |
|---|---|
| Fund vault from the UI | 0xd10ea135ce05de12f2e67286922e73747df312dc33f5935c7be31e5e151bb936 |
| setAgent from the UI | 0x5f9d68206adb1f126b4bf74dcfe9e11633ca5e581079e7e9418b86d524f15e80 |

Verified in the browser: company page (read + decrypt remaining, decrypt payments), merchant page (#0 deliver, #1 refused), public receipts page (amounts locked), stranger page (refused, same handle as the Node e2e).

Note: payments #0 and #1 above were sent with a cleartext padded memo (`order-1`, `order-2`) by an earlier e2e. `scripts/e2e.ts` now sends `keccak256(orderId)`; rerun it for final evidence.

## Re-run with hashed memos, vault balance and underfunded case, 2026-12-16 (`npx tsx scripts/e2e.ts`)
| Step | Tx | Observed |
|---|---|---|
| 1 setAgent (cap 100) | 0xf9c4862ec8c8e56af7c236d658cfb36030ff1922b97850c111ad2070bc6a52dc | success; agent decrypts cap |
| 2 pay 40 | 0x27f298bde224d0beb6dcb620ebc0613dca95b4024f2b4218804847328c81cc79 | paymentId 2; t == 40; remaining 60; memo is keccak256("order-1") |
| 3 pay 80 (over cap) | 0x8d123dd848b5c8af716b3ef9e2bda380afeb8a54388e9878d4e73a3220f31f7d | paymentId 3; success, t == 0, merchant refuses |
| Stranger | n/a | refused (not entitled) |
| 5 allowOwnerBalance | 0x90f644627b6e473cfe92466e8c62890f1a40866a2ab8ba63c952f64250d15d61 | owner decrypts vault balance = 520 (500 + 100 funded, minus 80 paid) |
| 6 setAgent (cap 5000) | 0xb498bf7892c93ba023973e49a86a3636b658300c8af17d6a686b2dc86f05ac9c | cap far above the balance |
| 6 pay 620 (> vault balance 520) | 0x4ddd28476a94aa4d3b18acf4cc4dd157b6321153f92750b6a065bb405c5254c5 | paymentId 4; success, t == 0, remaining unchanged (5000), merchant refuses |

The balance assertion in the first run of this block was wrong (assumed <= 500) and was corrected; the 520 figure matches the funding history.

## Fresh vault for the hosted demo, 2026-12-16 (hashed memos only)
Vault `0xca0075c56697faa5584d5e328d48bbfe19cd23d5`, owner = company key, token = cUSDCMock. The earlier vault `0x4300e9de…37a9` has two cleartext memos (#0, #1), so the app now defaults to this one.

| Step | Tx | Observed |
|---|---|---|
| Deploy | 0x54aa508cd0cbdfc7af20edb91a2ca1837207153a362fa0cf697d8abaf64a3021 | block 148848299, success |
| Fund 300 | 0xecfeee95febf953f6ea9b4a0a4d393305397d5ad3cea6385f2f65b15ad2e7625 | plain confidentialTransfer |
| 1 setAgent (cap 100) | 0xb9c8333f75bb12cfefae3142495db8072bfbc3e2d9ee9c0ae2463db06dcdcbcb | agent decrypts cap |
| 2 pay 40 | 0xbc7087bb585d3e13fa10d481af443eb1f93c29bec8dd6983e3b13243934317be | paymentId 0; t == 40; remaining 60 |
| 3 pay 80 (over cap) | 0x0da1dff8eb7a297067b2a0f8af20db7300d1bfbd64fc384340d6234b091260b0 | paymentId 1; no revert, t == 0, merchant refuses |
| Stranger | n/a | not entitled to decrypt |
| 5 allowOwnerBalance | 0xff0cd6a45e1b37f2ee25a9d22a839f6bddae81d6bf666dc0145e0ba84f1efd29 | vault balance 260 (300 - 40) |
| 6 setAgent (cap 5000) | 0xc6056c51ef1c1bd3179880f06c2d8874da6ac3ebf00110d5100552dbb247fa47 | |
| 6 pay > balance | 0x0a7fbfa29403087d095c7d02784c26151357bcda369b413968fcafe01475d32c | paymentId 2; t == 0, remaining unchanged (5000) |

All e2e checks PASS. Agent now has cap 5000 and the vault holds 260 cUSDC.

## Vault with recipient allowlist, 2026-12-16 (current)
Vault `0x5e574a87c317613aa0ec1d3883f09324129f1dd9`, owner = company key. `pay` reverts with `RecipientNotAllowed` unless the owner called `allowRecipient(agent, recipient)`. The vault above (`0xca0075c5…23d5`, no allowlist) is superseded; its balance (260 cUSDC) was not withdrawn.

| Step | Tx | Observed |
|---|---|---|
| Deploy | 0x684e0a8c17056c94cb807b573c22bec8d44cef881e7692474575848c72697a36 | block 148853615, success |
| Fund 100 | 0x2560a6ced31677e63cb414a96ad02b1e32b3efd715b62735eefa539650a32751 | plain confidentialTransfer |
| 1 setAgent (cap 100) | 0x12153103349d72760f91836e58f6bbb1e2a207b6c49cc03376078c14f7ad4704 | agent decrypts cap |
| 1b allowRecipient (merchant) | 0x98a0e3eabe4a5813f7ce7611d8887127732cd47af75ae219156c9d81a22d2294 | success |
| 1b pay to an unlisted address | n/a | rejected at gas estimation, no transaction sent |
| 2 pay 40 | 0x49c8fd467f12b105f8ed78dd08aeede5ca75b7b9e0080d34d56ca0e89151a3ce | paymentId 0; t == 40; remaining 60 |
| 3 pay 80 (over cap) | 0x02e25af7b6188ef91007780ddbd9ffad1403d99739fb452bd2d9087f5cf1f1e5 | paymentId 1; no revert, t == 0, merchant refuses |
| Stranger | n/a | not entitled to decrypt |
| 5 allowOwnerBalance | 0xd5231f06ad40524d08cc68e48bb46a57f66cc1117dd336673a939f7e5ebb36b1 | vault balance 60 (100 - 40) |
| 6 setAgent (cap 5000) | 0x89afff87715bd94137eb70c8eb7c69420a65939e8c659bf56850081c1d8df78e | |
| 6 pay > balance | 0x484ed1a80cea49bd72f540cb9d584a311b6710c0ac8fa669ce006ee869b2f2dd | paymentId 2; t == 0, remaining unchanged (5000) |

All e2e checks PASS. forge: 19 tests pass; removing the allowlist check makes the 2 new revert tests fail.

## Pending redeploy
`contracts/SpendVault.sol` now has the per-pair freeze, `clearFreeze` and two-step ownership. It is not deployed. Every vault listed above, including the current `0x5e574a87c317613aa0ec1d3883f09324129f1dd9`, is an older build without them. The updated `scripts/e2e.ts` (14 txs with the freeze steps) and `scripts/e2e402.ts` have not been run on chain.
