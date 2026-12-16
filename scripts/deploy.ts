// Deploy SpendVault to chain 97 from the company key (owner = company), then print the address.
import { readFileSync } from "node:fs";
import type { Address, Hex } from "viem";
import { makeSdk, need } from "./lib/sdk.ts";

const art = JSON.parse(readFileSync("out/SpendVault.sol/SpendVault.json", "utf8"));
const c = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);
const hash = await c.walletClient.deployContract({
  abi: art.abi,
  bytecode: art.bytecode.object as Hex,
  args: [need("CUSDC_MOCK") as Address, c.account.address],
});
const r = await c.publicClient.waitForTransactionReceipt({ hash });
console.log(JSON.stringify({ deployTx: hash, vault: r.contractAddress, status: r.status, block: r.blockNumber.toString() }));
