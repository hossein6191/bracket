"use client";

// One order. The brief exactly as it was sent, the tier marks the validators agreed on, where the
// money went, the sentence the contract wrote, and the delivery track (components/delivery-track.tsx):
// accept, deliver, release or dispute, settle or reclaim, with the moves open to whoever is looking.

import { useLocal } from "@/components/use-local";
import { quoteTxOf } from "@/lib/tx-memory";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Address } from "@/components/address";
import { ContractLine, MoneyRow, OutcomeBadge, StatusBadge, TierList } from "@/components/bracket";
import { DeliveryTrack } from "@/components/delivery-track";
import { BlockSkeleton, ReadBlock } from "@/components/read-state";
import { SectionHelp } from "@/components/section-help";
import { LiquidButton } from "@/components/ui/liquid-glass-button";
import { useMe } from "@/components/use-me";
import { useRead } from "@/components/use-read";
import { cardPath, contractAddress, invalidateReads, parseOrderId, readCard, readOrder, type Card, type Order, txUrl } from "@/lib/chain";
import { siteRegister } from "@/lib/register";
import { gen, orderName, when } from "@/lib/format";
import { outcomeMeaning, viewerOf } from "@/lib/words";
import { cn } from "@/lib/utils";

const box = "surface p-5 sm:p-6";

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const orderId = parseOrderId(id);
  if (!orderId)
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-10">
        <h1 className="text-3xl font-bold tracking-tight">Order</h1>
        <div className={cn(box, "space-y-3 text-sm")}>
          <p className="font-medium">That is not an order id.</p>
          <p className="text-muted-foreground">An order is named by an O and its number, like O7. The ledger lists the newest ones.</p>
          <LiquidButton asChild size="sm" className="text-foreground">
            <Link href="/ledger">
              <span className="relative z-10 inline-flex items-center gap-1.5">
                Open the ledger <ArrowRight />
              </span>
            </Link>
          </LiquidButton>
        </div>
      </div>
    );
  return <OrderView id={orderId} />;
}

function OrderView({ id }: { id: string }) {
  // The contract this browser writes to: when another tab picks another one on /deploy, the
  // order is read again from it, so the buttons never act on a contract other than the one shown.
  const register = useLocal(contractAddress, siteRegister());
  const order = useRead(() => readOrder(id), [id, register]);
  const o = order.data;
  const card = useRead(() => readCard(o?.card ?? ""), [o?.card ?? "", register], { enabled: !!o?.card });

  const refresh = () => {
    invalidateReads();
    void order.refresh();
    void card.refresh();
  };

  return (
    <div className="container-site space-y-6 py-8">
      <Link href="/orders" className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeft className="size-3.5" /> Your orders
      </Link>
      <ReadBlock
        state={order}
        skeleton={<BlockSkeleton lines={8} />}
        empty={
          <div className={cn(box, "space-y-3 text-sm")}>
            <p className="font-medium">There is no order {id} on this contract.</p>
            <p className="text-muted-foreground">Orders are numbered in the order they were asked. The ledger lists the newest ones.</p>
            <LiquidButton asChild size="sm" className="text-foreground">
              <Link href="/ledger">
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  Open the ledger <ArrowRight />
                </span>
              </Link>
            </LiquidButton>
          </div>
        }
      >
        {(d) => <OrderBody order={d} card={card.data} cardLoading={card.loading} onDone={refresh} />}
      </ReadBlock>
    </div>
  );
}

function OrderBody({ order: o, card: c, cardLoading, onDone }: { order: Order; card: Card | null; cardLoading: boolean; onDone: () => void }) {
  const me = useMe();
  const viewer = viewerOf(o, me.address);
  return (
    <div className="space-y-6">
      <header className={cn(box, "space-y-3")}>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{orderName(o.id)}</h1>
          <OutcomeBadge outcome={o.outcome} />
          <StatusBadge status={o.status} />
          <QuoteTxLink order={o.id} />
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Asked on</dt>
            <dd>
              <Link href={cardPath(o.card)} className="font-mono text-brand underline-offset-4 hover:underline">
                {o.card}
              </Link>
              {c ? <span className="text-muted-foreground"> · {c.title}</span> : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Buyer{viewer === "buyer" ? " (you)" : ""}</dt>
            <dd>
              <Address value={o.buyer} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Maker{viewer === "maker" ? " (you)" : ""}</dt>
            <dd>
              <Address value={o.maker} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Asked</dt>
            <dd>{when(o.at) || "not recorded"}</dd>
          </div>
        </dl>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-start">
        <section className={cn(box, "min-w-0 space-y-3")} aria-labelledby="brief-title">
          <h2 id="brief-title" className="text-lg font-semibold">
            The brief <SectionHelp k="order-brief" />
          </h2>
          <p className="doc-text rounded-xl border bg-background/50 p-3 text-foreground/90">{o.brief || "The brief is not in this row."}</p>
          {o.briefDigest ? (
            <p className="text-xs text-muted-foreground">
              Fingerprint <span className="break-hash font-mono">{o.briefDigest}</span>
            </p>
          ) : null}
        </section>

        <section className={cn(box, "min-w-0 space-y-3")} aria-labelledby="result-title">
          <h2 id="result-title" className="text-lg font-semibold">
            The result <SectionHelp k="order-result" />
          </h2>
          <p className="text-sm text-foreground/90">
            {o.outcome === "exact" ? `Tier ${o.tier} sets the price: ${gen(o.priceAtto)}. ` : ""}
            {outcomeMeaning(o.outcome, o.mask).replace(/\byou sent\b/g, "the buyer sent").replace(/\bpaid you\b/g, "paid the buyer")}
          </p>
          {o.mask === "?" ? (
            <p className="text-xs text-muted-foreground">Stored value: a question mark. The two askings did not name the same tiers.</p>
          ) : c ? (
            <TierList tiers={c.tiers} chosen={o.tier} mask={o.mask} />
          ) : cardLoading ? (
            <BlockSkeleton lines={3} />
          ) : (
            <p className="text-xs text-muted-foreground">
              Stored value <span className="font-mono text-foreground">{o.mask || "none"}</span>: one mark per tier of the card, 1 where the tier
              covers the whole brief.
            </p>
          )}
          <ContractLine line={o.line} />
        </section>
      </div>

      <section className={cn(box, "space-y-3")} aria-labelledby="money-title">
        <h2 id="money-title" className="text-lg font-semibold">
          The money <SectionHelp k="order-money" />
        </h2>
        <MoneyRow order={o} />
      </section>

      <DeliveryTrack order={o} viewer={viewer} onDone={onDone} />
    </div>
  );
}

/** The explorer link of the transaction that made this order, when this browser sent it. */
function QuoteTxLink({ order }: { order: string }) {
  const hash = useLocal(() => quoteTxOf(order), "");
  if (!hash) return null;
  return (
    <a
      href={txUrl(hash)}
      target="_blank"
      rel="noreferrer"
      className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-xs text-primary transition-colors hover:bg-primary/20"
    >
      View the transaction · {hash.slice(0, 10)}…{hash.slice(-6)} ↗
    </a>
  );
}
