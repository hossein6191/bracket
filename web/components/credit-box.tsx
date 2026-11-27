"use client";

// The connected wallet's credit on the contract: what it may stake on an accept (a maker) or put up as a
// dispute bond (a buyer), and withdraw whenever it likes. A stake or a bond held on an order is not credit
// until that order ends.

import * as React from "react";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";

import { TxBlock } from "@/components/tx-block";
import { Input } from "@/components/ui/input";
import { RetroButton } from "@/components/ui/button-retro";
import { useMe } from "@/components/use-me";
import { useRead } from "@/components/use-read";
import { succeeded, useTx } from "@/components/use-tx";
import { WalletGate } from "@/components/wallet-gate";
import { calls, readCredit } from "@/lib/chain";
import { gen, genText, toAtto } from "@/lib/format";
import { cn } from "@/lib/utils";

const icon = "mr-1 inline size-3.5 align-[-2px]";

export function CreditBox({
  need = 0n,
  why = "",
  onChange,
  className,
}: {
  /** what the next move stakes from credit; the box suggests depositing the shortfall */
  need?: bigint;
  /** what that stake is for, e.g. "the dispute bond" */
  why?: string;
  onChange?: (creditAtto: bigint) => void;
  className?: string;
}) {
  const me = useMe();
  const credit = useRead(() => readCredit(me.address), [me.address], { enabled: !!me.address });
  const have = BigInt(credit.data ?? "0");
  const short = need > have ? need - have : 0n;
  const [typed, setAmount] = React.useState<string | null>(null);
  // Until the visitor types, the field offers exactly the shortfall.
  const amount = typed ?? (short > 0n ? genText(short) : "");
  const tx = useTx(() => {
    void credit.refresh();
  });
  const running = tx.sending || (!!tx.hash && !tx.final);
  const changeRef = React.useRef(onChange);
  React.useEffect(() => {
    changeRef.current = onChange;
  });
  React.useEffect(() => {
    if (credit.data !== null) changeRef.current?.(BigInt(credit.data));
  }, [credit.data]);

  let value = 0n;
  let problem = "";
  try {
    value = amount.trim() ? toAtto(amount) : 0n;
    if (amount.trim() && value === 0n) problem = "A deposit is more than zero.";
  } catch (e) {
    problem = e instanceof Error ? e.message : "Enter an amount like 0.5";
  }

  return (
    <div className={cn("space-y-3 rounded-xl border bg-background/50 p-4 text-sm", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">Your credit on the contract</p>
        <p className="font-mono text-base font-semibold tabular-nums">{me.address ? (credit.loading && credit.data === null ? "…" : gen(have)) : "connect a wallet"}</p>
      </div>
      <p className="text-xs text-muted-foreground">
        Credit is GEN you deposited, plus stakes and bonds that came back to you. An accept stakes a tenth of the price from it and a dispute
        puts up the same tenth as a bond. It stays yours: withdraw it whenever nothing needs it.
        {need > 0n ? ` ${why || "The next move"} needs ${gen(need)}${short > 0n ? `, so ${gen(short)} more` : ", and you have it"}.` : ""}
      </p>
      {credit.error ? <p className="text-xs text-gold">Could not read your credit from the network. It is still there; the page reads it again after the next transaction.</p> : null}
      <WalletGate action="deposit or withdraw credit">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-muted-foreground">
            Deposit, in GEN
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.5" className="w-32 font-mono" disabled={running} />
          </label>
          <RetroButton type="button" variant="cyan" disabled={running || !me.ready || !!problem || value === 0n} onClick={() => void tx.start(calls.deposit(value))}>
            <ArrowDownToLine className={icon} /> {running && tx.call?.fn === "deposit" ? "Depositing" : value > 0n ? `Deposit ${gen(value)}` : "Deposit"}
          </RetroButton>
          <RetroButton type="button" variant="white" disabled={running || !me.ready || have === 0n} onClick={() => void tx.start(calls.withdraw())}>
            <ArrowUpFromLine className={icon} /> {running && tx.call?.fn === "withdraw" ? "Withdrawing" : `Withdraw ${gen(have)}`}
          </RetroButton>
        </div>
        {problem && amount.trim() ? <p className="mt-1 text-xs text-gold">{problem}</p> : null}
      </WalletGate>
      <TxBlock tx={tx} label={tx.call?.fn === "withdraw" ? "Withdrawing your credit" : "Depositing credit"} />
      {succeeded(tx.final) ? (
        <p className="text-xs text-foreground" role="status">
          {tx.call?.fn === "withdraw" ? "Withdrawn: the GEN lands in your wallet a few seconds after the transaction is final." : "Deposited: the credit is on the contract now and the box above shows it."}
        </p>
      ) : null}
    </div>
  );
}
