import { createPublicClient, createWalletClient, custom, http, type Account, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBsc } from "viem/chains";
import { ZamaSDK, bscTestnet } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";
import { createConfig } from "@zama-fhe/sdk/viem";
import { vaultAbi } from "../../scripts/lib/vault.ts";

export { vaultAbi };
export const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78" as Address;
export const DEFAULT_VAULT = "0x5e574a87c317613aa0ec1d3883f09324129f1dd9" as Address;
const RPC = "https://bsc-testnet.bnbchain.org";

export const publicClient = createPublicClient({ chain: viemBsc, transport: http(RPC) });

function build(account: Address, walletClient: ReturnType<typeof createWalletClient>) {
  const config = createConfig({
    chains: [{ ...bscTestnet, network: RPC }],
    publicClient,
    walletClient: walletClient as never,
    relayers: { [bscTestnet.id]: web() },
  });
  return { account, publicClient, walletClient, sdk: new ZamaSDK(config) };
}

export async function connect() {
  const eth = (window as unknown as { ethereum?: any }).ethereum;
  if (!eth) throw new Error("No browser wallet found");
  const [account] = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x61" }] });
  } catch {
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: "0x61", chainName: "BSC Testnet", rpcUrls: [RPC], nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 } }],
    });
  }
  return build(account, createWalletClient({ account, chain: viemBsc, transport: custom(eth) }));
}
export type Session = Awaited<ReturnType<typeof connect>>;

/** Throwaway in-browser key with no on-chain rights: the "stranger". */
export function strangerSession(): Session {
  const acct: Account = privateKeyToAccount(generatePrivateKey());
  return build(acct.address, createWalletClient({ account: acct, chain: viemBsc, transport: http(RPC) }));
}

export async function decrypt(s: Session, handle: Hex, contract: Address): Promise<bigint> {
  const out = await s.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
  return BigInt(out[handle] as bigint);
}
