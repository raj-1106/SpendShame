// Plain confidentialTransfer of cUSDCMock from the company key to the vault. Usage: tsx scripts/fundvault.ts <whole USDC>
import { parseUnits, type Address, type Hex } from "viem";
import { makeSdk, need } from "./lib/sdk.ts";

const c = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);
const res = await c.sdk
  .createToken(need("CUSDC_MOCK") as Address)
  .confidentialTransfer(need("SPEND_VAULT") as Address, parseUnits(process.argv[2] ?? "500", 6));
console.log("fund vault:", res.txHash ?? res);
