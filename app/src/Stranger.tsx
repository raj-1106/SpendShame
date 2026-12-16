import { useState } from "react";
import { type Address, type Hex } from "viem";
import { decrypt, publicClient, strangerSession, vaultAbi, DEFAULT_VAULT } from "./chain.ts";

export function Stranger() {
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [id, setId] = useState("0");
  const [out, setOut] = useState<{ who: string; ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  const attempt = async () => {
    setBusy(true);
    setOut(undefined);
    const s = strangerSession(); // fresh random key: no on-chain rights
    try {
      const p = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [BigInt(id)] });
      const v = await decrypt(s, p.transferred as Hex, vault);
      setOut({ who: s.account, ok: true, text: `UNEXPECTED: decrypted ${v}` });
    } catch (e) {
      setOut({ who: s.account, ok: false, text: (e as Error).message.split("\n")[0] });
    }
    setBusy(false);
  };
  return (
    <section>
      <h1>Stranger decrypt demo</h1>
      <p>A brand-new random key tries to decrypt a real payment amount on the vault. It should be refused: only the agent, merchant and company are granted access.</p>
      <p>
        <label>Vault <input style={{ width: "28em" }} value={vault} onChange={(e) => setVault(e.target.value as Address)} /></label>{" "}
        payment # <input style={{ width: "3em" }} value={id} onChange={(e) => setId(e.target.value)} />{" "}
        <button disabled={busy} onClick={attempt}>{busy ? "trying..." : "Try to decrypt as a stranger"}</button>
      </p>
      {out && (
        <p style={{ color: out.ok ? "crimson" : "green" }}>
          <b>{out.ok ? "" : "REFUSED as expected. "}</b>
          stranger {out.who}: {out.text}
        </p>
      )}
    </section>
  );
}
