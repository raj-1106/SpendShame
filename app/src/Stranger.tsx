import { useState } from "react";
import type { Address, Hex } from "viem";
import { decrypt, publicClient, strangerSession, vaultAbi, DEFAULT_VAULT } from "./chain.ts";
import { Activity, Btn, PageHeader, Field, useActions } from "./ui.tsx";

export function Stranger() {
  const [vault, setVault] = useState<Address>(DEFAULT_VAULT);
  const [id, setId] = useState("0");
  const [out, setOut] = useState<{ who: string; ok: boolean; text: string }>();
  const { busy, feed, run } = useActions();
  return (
    <section className="page">
      <PageHeader title="Stranger demo" who="Anyone, no wallet: tries to decrypt with a random key and gets refused.">A brand-new random key tries to read a real payment amount. Only the agent, the merchant and the company have a decrypt grant, so the stranger should be refused.</PageHeader>
      <div className="sheet">
        <div className="row">
          <Field grow mono label="Vault address" value={vault} onChange={(v) => setVault(v as Address)} />
          <Field label="Payment #" value={id} onChange={setId} />
          <Btn kind="primary" busy={busy.try} wait="Asking the Zama relayer to decrypt, about 6 s." onClick={run("try", async () => {
            setOut(undefined);
            const s = strangerSession(); // fresh random key, no on-chain rights
            const p = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payment", args: [BigInt(id)] });
            try {
              const v = await decrypt(s, p.transferred as Hex, vault);
              setOut({ who: s.account, ok: true, text: `Unexpected: decrypted ${v}` });
            } catch (e) {
              setOut({ who: s.account, ok: false, text: (e as Error).message.split("\n")[0] });
            }
          })}>Try to decrypt as a stranger</Btn>
        </div>
      </div>
      {out && (
        <div role="status" className={`banner ${out.ok ? "bad" : "ok"}`}>
          <b>{out.ok ? "Leak!" : "Refused, as designed."}</b> Stranger <span className="mono">{out.who}</span>: {out.text}
        </div>
      )}
      <Activity feed={feed} />
    </section>
  );
}
