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
