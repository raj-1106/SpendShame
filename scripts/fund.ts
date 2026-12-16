// Mint USDCMock to the company key (open mint, verified) and/or shield it into cUSDCMock. Sends transactions.
// Usage: tsx scripts/fund.ts <amount in whole USDC> [mint|shield|both]   (default both)
import { parseAbi, parseUnits, type Address, type Hex } from "viem";
import { makeSdk, need } from "./lib/sdk.ts";

const USDC = need("USDC_MOCK") as Address;
const CUSDC = need("CUSDC_MOCK") as Address;
const amount = parseUnits(process.argv[2] ?? "1000", 6);
const step = process.argv[3] ?? "both";

const c = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);

if (step !== "shield") {
  const hash = await c.walletClient.writeContract({
    address: USDC,
    abi: parseAbi(["function mint(address to, uint256 amount)"]),
    functionName: "mint",
    args: [c.account.address, amount],
  });
  await c.publicClient.waitForTransactionReceipt({ hash });
  console.log("mint tx:", hash);
}

if (step !== "mint") {
  const res = await c.sdk.createWrappedToken(CUSDC).shield(amount);
  console.log("shield:", res);
}
