// Day-2 spike: SDK node() on chain 97. Stages 1-2 send no transaction.
// Stage 3 sends one cUSDCMock transfer and runs only with SPIKE_SEND=1.
import { makeSdk, need } from "./lib/sdk.ts";
import type { Hex, Address } from "viem";

const CUSDC = need("CUSDC_MOCK") as Address;
const sender = makeSdk(need("COMPANY_PRIVATE_KEY") as Hex);
const recipient = makeSdk(need("AGENT_PRIVATE_KEY") as Hex);

async function timed<T>(label: string, f: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  const r = await f();
  console.log(`${label}: ${Date.now() - t0} ms`);
  return r;
}

// 1. encrypt (relayer input proof), no tx
const enc = await timed("encrypt", () =>
  sender.sdk.encrypt({
    values: [{ type: "euint64", value: 1n }],
    contractAddress: CUSDC,
    userAddress: sender.account.address,
  }),
);
console.log("handle:", enc.encryptedValues[0], "proof bytes:", (enc.inputProof.length - 2) / 2);

// 2. user-decrypt own balance, no tx
const bal = await timed("balanceOf(sender)", () =>
  sender.sdk.createToken(CUSDC).balanceOf(sender.account.address),
);
console.log("sender cUSDCMock balance:", bal);

// 3. transfer 1 unit sender -> recipient, recipient decrypts
if (process.env.SPIKE_SEND === "1") {
  const before = await recipient.sdk.createToken(CUSDC).balanceOf(recipient.account.address);
  const res = await timed("confidentialTransfer", () =>
    sender.sdk.createToken(CUSDC).confidentialTransfer(recipient.account.address, 1n),
  );
  console.log("transfer result:", res);
  const after = await timed("balanceOf(recipient)", () =>
    recipient.sdk.createToken(CUSDC).balanceOf(recipient.account.address),
  );
  console.log(`recipient balance ${before} -> ${after}`);
} else {
  console.log("stage 3 skipped (set SPIKE_SEND=1 to send one transfer)");
}
