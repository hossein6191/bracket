"use client";

// The delivery track of one order: where it is (booked, accepted, delivered, ended), the countdown that
// runs on the chain's clock, the five plain answers every waiting moment owes the visitor (lib/delivery.ts),
// and the moves open to whoever is looking. On the demo maker's translation card a buyer can also ask the
// demo maker to accept and to deliver one of its pages, so one wallet walks the whole track.

import * as React from "react";
import { Bot, Check, ExternalLink, Gavel, HandCoins, Send, Timer, Undo2, X } from "lucide-react";

import { CreditBox } from "@/components/credit-box";
import { SectionHelp } from "@/components/section-help";
import { TxBlock } from "@/components/tx-block";
import { TxRail } from "@/components/tx-rail";
import { Input } from "@/components/ui/input";
import { RetroButton } from "@/components/ui/button-retro";
import { Textarea } from "@/components/ui/textarea";
import { useChainClock } from "@/components/use-chain-clock";
import { askDemo, useDemoStatus } from "@/components/use-demo";
import { useMe } from "@/components/use-me";
import { succeeded, useTx } from "@/components/use-tx";
import { useGuideProgress } from "@/components/guide-progress";
import { WalletGate } from "@/components/wallet-gate";
import { LIMITS, calls, disputeOutcome, stakeOf, textProblem, tidy, urlProblem, type Call, type Order } from "@/lib/chain";
import { deliveryState, maskWords, notReadWords, trackStep, verdictLabel } from "@/lib/delivery";
import { DEMO_PAGES, DEMO_REASON } from "@/lib/demo-maker";
import { gen, orderName, span } from "@/lib/format";
import { sentence, type Viewer } from "@/lib/words";
import { cn } from "@/lib/utils";

const box = "surface p-5 sm:p-6";
const icon = "mr-1 inline size-3.5 align-[-2px]";
const STEPS = ["Booked", "Accepted", "Delivered", "Ended"];

export function DeliveryTrack({ order: o, viewer, onDone }: { order: Order; viewer: Viewer; onDone: () => void }) {
  const me = useMe();
  const clock = useChainClock();
  const demo = useDemoStatus();
  const tx = useTx(() => onDone());
  const running = tx.sending || (!!tx.hash && !tx.final);
  const send = (call: Call) => void tx.start(call);
  // Before the first tick the windows read as still open; the clock fills in within a second.
  const st = deliveryState(o, viewer, clock || o.acceptedAt || o.at);
  const step = trackStep(o.status);
  const isDemo = !!demo?.online && !!demo.bot && o.maker === demo.bot && o.card === demo.cards.translation;
  const stake = stakeOf(o.priceAtto);
  useGuideProgress("order", step >= 4 ? 4 : viewer === "buyer" ? 2 : viewer === "maker" ? 3 : 0);

  const dispute = tx.call?.fn === "dispute" ? disputeOutcome(tx.final) : null;
  const label: Record<string, string> = {
    accept: "Accepting",
    decline: "Declining",
    cancel: "Cancelling",
    deliver: "Delivering",
    release: "Releasing",
    dispute: "Disputing: the validators read the page",
    settle: "Settling",
    reclaim: "Reclaiming",
  };

  return (
    <section className={cn(box, "space-y-4")} aria-labelledby="track-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="track-title" className="text-lg font-semibold">
          Where this order is <SectionHelp k="order-next" />
        </h2>
        {st.deadline > 0 ? (
          <span className={cn("inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-sm tabular-nums", st.left < 120 ? "border-gold/50 text-gold" : "border-brand/40 text-brand")} aria-live="polite">
            <Timer className="size-4" /> {span(st.left)}
          </span>
        ) : null}
      </div>

      {o.outcome === "exact" ? (
        <ol className="grid grid-cols-4 gap-1.5" aria-label="delivery track">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={step === i + 1 ? "step" : undefined}
              className={cn(
                "rounded-[4px] border px-2 py-1 text-center font-mono text-[11px] uppercase tracking-wide",
                step > i + 1 || (step === 4 && i === 3) ? "border-keeps/40 bg-keeps/10 text-keeps" : step === i + 1 ? "border-brand/50 bg-brand/10 text-foreground" : "border-border text-muted-foreground",
              )}
            >
              {s}
            </li>
          ))}
        </ol>
      ) : null}

      <div className="rounded-xl border bg-background/50 p-4">
        <p className="font-medium">{st.title}</p>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-[9rem_1fr]">
          <dt className="text-xs text-muted-foreground">What is happening</dt>
          <dd>{st.happening}</dd>
          <dt className="text-xs text-muted-foreground">How long</dt>
          <dd>{st.howLong}</dd>
          <dt className="text-xs text-muted-foreground">Do you need to act</dt>
          <dd>{st.act}</dd>
          <dt className="text-xs text-muted-foreground">Can you leave</dt>
          <dd>{st.leave}</dd>
          <dt className="text-xs text-muted-foreground">Where the money is</dt>
          <dd>{st.money}</dd>
        </dl>
      </div>

      {o.url ? (
        <p className="text-sm">
          The delivery page:{" "}
          <a href={o.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all font-mono text-xs text-brand underline-offset-4 hover:underline">
            {o.url} <ExternalLink className="size-3" />
          </a>
        </p>
      ) : null}

      {o.status === "judged" ? <VerdictReceipt order={o} /> : null}

      {/* ---- booked ---- */}
      {st.stage === "booked" && viewer === "buyer" ? (
        <WalletGate action="cancel this order">
          <div className="flex flex-wrap gap-3">
            <RetroButton type="button" variant="darkGray" disabled={running || !me.ready} onClick={() => send(calls.cancel(o.id))}>
              <Undo2 className={icon} /> {running && tx.call?.fn === "cancel" ? "Cancelling" : `Cancel and take ${gen(o.priceAtto)} back`}
            </RetroButton>
          </div>
        </WalletGate>
      ) : null}
      {st.stage === "booked" && viewer === "buyer" && isDemo ? <DemoAccept order={o} onDone={onDone} /> : null}
      {st.stage === "booked" && viewer === "buyer" && demo?.online && o.maker === demo.bot && !isDemo ? (
        <p className="text-sm text-muted-foreground">The demo maker only works orders on its translation card, {demo.cards.translation}, the one its delivery pages were written for. Cancel this one to take the price back.</p>
      ) : null}
      {st.stage === "booked" && viewer === "maker" ? (
        <>
          <WalletGate action="accept or decline this order">
            <div className="flex flex-wrap gap-3">
              <RetroButton type="button" variant="cyan" disabled={running || !me.ready} onClick={() => send(calls.accept(o.id))}>
                <Check className={icon} /> {running && tx.call?.fn === "accept" ? "Accepting" : `Accept, staking ${gen(stake)}`}
              </RetroButton>
              <RetroButton type="button" variant="white" disabled={running || !me.ready} onClick={() => send(calls.decline(o.id))}>
                <X className={icon} /> {running && tx.call?.fn === "decline" ? "Declining" : "Decline and refund the buyer"}
              </RetroButton>
            </div>
          </WalletGate>
          <CreditBox need={stake} why="Accepting this order" />
        </>
      ) : null}

      {/* ---- accepted, work due ---- */}
      {st.stage === "due" && viewer === "maker" ? <DeliverForm order={o} running={running} ready={me.ready} send={send} /> : null}
      {st.stage === "due" && viewer === "buyer" && isDemo ? <DemoDeliver order={o} onDone={onDone} /> : null}
      {st.stage === "overdue" && viewer === "buyer" ? (
        <WalletGate action="reclaim this order">
          <RetroButton type="button" variant="cyan" disabled={running || !me.ready} onClick={() => send(calls.reclaim(o.id))}>
            <HandCoins className={icon} /> {running && tx.call?.fn === "reclaim" ? "Reclaiming" : `Reclaim ${gen(o.priceAtto)} and the ${gen(o.stakeAtto)} stake`}
          </RetroButton>
        </WalletGate>
      ) : null}
      {(st.stage === "overdue" || st.stage === "due") && viewer === "maker" ? (
        <WalletGate action="decline this order">
          <RetroButton type="button" variant="white" disabled={running || !me.ready} onClick={() => send(calls.decline(o.id))}>
            <X className={icon} /> {running && tx.call?.fn === "decline" ? "Declining" : "Decline: refund the buyer, take my stake back"}
          </RetroButton>
        </WalletGate>
      ) : null}

      {/* ---- delivered, in review ---- */}
      {st.stage === "review" && viewer === "buyer" ? (
        <ReviewMoves order={o} running={running} ready={me.ready} send={send} demo={isDemo} />
      ) : null}
      {st.stage === "review_over" && me.address ? (
        <WalletGate action="settle this order">
          <div className="flex flex-wrap gap-3">
            <RetroButton type="button" variant="cyan" disabled={running || !me.ready} onClick={() => send(viewer === "buyer" ? calls.release(o.id) : calls.settle(o.id))}>
              <Check className={icon} /> {running ? "Sending" : viewer === "buyer" ? `Release ${gen(o.priceAtto)} to the maker` : `Settle: pay the maker ${gen(o.priceAtto)}`}
            </RetroButton>
          </div>
        </WalletGate>
      ) : null}

      {viewer === "nobody" && step > 0 && step < 4 ? (
        <p className="text-sm text-muted-foreground">Connect the buyer&apos;s wallet or the maker&apos;s to make a move here. Reading needs no wallet.</p>
      ) : null}

      <TxBlock tx={tx} label={`${label[tx.call?.fn ?? ""] ?? "Sending"} ${orderName(o.id)}`} votes={tx.call?.fn === "dispute"} />
      {dispute?.kind === "not_read" ? (
        <p className="rounded-lg border border-gold/40 bg-gold/10 p-3 text-sm text-foreground" role="status">
          {notReadWords(dispute.fetchFailures)}
        </p>
      ) : null}
      {dispute?.kind === "judged" ? (
        <p className="rounded-lg border border-keeps/40 bg-keeps/10 p-3 text-sm text-foreground" role="status">
          The validators read the page: {verdictLabel(dispute.verdict).toLowerCase()}. The receipt above shows who got what.
        </p>
      ) : null}
      {succeeded(tx.final) && tx.call?.fn !== "dispute" ? (
        <p className="rounded-lg border border-keeps/40 bg-keeps/10 p-3 text-sm text-foreground" role="status">
          Done. The panel above now shows where the order is and what comes next. Money a call moves lands a few seconds after it is final.
        </p>
      ) : null}
    </section>
  );
}

function DeliverForm({ order: o, running, ready, send }: { order: Order; running: boolean; ready: boolean; send: (c: Call) => void }) {
  const [url, setUrl] = React.useState("");
  const problem = urlProblem(url);
  return (
    <WalletGate action="deliver this order">
      <div className="space-y-2">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">The page that holds the work</span>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://raw.githubusercontent.com/you/repo/<commit>/work.html" className="font-mono text-xs" disabled={running} />
        </label>
        <p className="text-xs text-muted-foreground">
          One https page, no query or #. If the buyer disputes, every validator fetches it and reads its text against the tier booked; a
          commit-pinned address keeps it from changing in between.
        </p>
        {url && problem ? <p className="text-xs text-gold">{problem}</p> : null}
        <RetroButton type="button" variant="cyan" disabled={running || !ready || !!problem} onClick={() => send(calls.deliver(o.id, url))}>
          <Send className={icon} /> {running ? "Delivering" : "Deliver this page"}
        </RetroButton>
      </div>
    </WalletGate>
  );
}

function ReviewMoves({ order: o, running, ready, send, demo }: { order: Order; running: boolean; ready: boolean; send: (c: Call) => void; demo: boolean }) {
  const [reason, setReason] = React.useState("");
  const bond = stakeOf(o.priceAtto);
  const [credit, setCredit] = React.useState<bigint | null>(null);
  const problem = reason ? textProblem(reason, LIMITS.reason, "The reason") : "";
  const short = credit !== null && credit < bond;
  return (
    <div className="space-y-4">
      <WalletGate action="release this order">
        <RetroButton type="button" variant="cyan" disabled={running || !ready} onClick={() => send(calls.release(o.id))}>
          <Check className={icon} /> {running ? "Sending" : `Release ${gen(o.priceAtto)} to the maker`}
        </RetroButton>
      </WalletGate>
      <div className="space-y-2 rounded-xl border bg-background/50 p-4">
        <p className="font-medium">
          <Gavel className={icon} /> Or dispute the delivery
        </p>
        <p className="text-xs text-muted-foreground">
          One consensus round: every validator fetches the page and asks, once with the terms first and once with the page first, whether it
          delivers what tier {o.tier} promises for your brief. Delivered: the maker is paid and your {gen(bond)} bond goes to the maker.
          Not delivered: {gen(o.priceAtto)} back to you with the maker&apos;s stake. Unclear: the price split in half. It takes a few
          minutes; you can leave while it runs.
        </p>
        <label className="grid gap-1 text-sm">
          <span>Your reason, {LIMITS.reason[0]} to {LIMITS.reason[1]} plain characters</span>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={LIMITS.reason[1] + 40} disabled={running} />
        </label>
        {demo ? (
          <button type="button" className="font-mono text-[11px] text-brand-secondary underline-offset-4 hover:underline" onClick={() => setReason(DEMO_REASON)}>
            + {DEMO_REASON}
          </button>
        ) : null}
        {problem ? <p className="text-xs text-gold">{sentence(problem)}</p> : null}
        <WalletGate action="dispute this delivery">
          <RetroButton type="button" variant="default" disabled={running || !ready || !reason || !!problem || short} onClick={() => send(calls.dispute(o.id, tidy(reason)))}>
            <Gavel className={icon} /> {running ? "Sending" : `Dispute, with a ${gen(bond)} bond from credit`}
          </RetroButton>
          {short ? <p className="mt-1 text-xs text-gold">Deposit {gen(bond - (credit ?? 0n))} more credit below first.</p> : null}
        </WalletGate>
        <CreditBox need={bond} why="The dispute bond" onChange={setCredit} />
      </div>
    </div>
  );
}

/** One request to the demo maker and the transaction it sent. */
function useDemoAsk(onDone: () => void) {
  const [hash, setHash] = React.useState("");
  const [error, setError] = React.useState("");
  const [asking, setAsking] = React.useState(false);
  const ask = async (path: "accept" | "deliver", body: Record<string, string>) => {
    setAsking(true);
    setError("");
    setHash("");
    const r = await askDemo(path, body);
    setAsking(false);
    if (r.ok) setHash(r.hash);
    else setError(sentence(r.reason));
  };
  return { hash, error, asking, ask, onDone };
}

function DemoAccept({ order: o, onDone }: { order: Order; onDone: () => void }) {
  const d = useDemoAsk(onDone);
  return (
    <div className="space-y-2 rounded-xl border border-brand-secondary/40 bg-brand-secondary/[0.05] p-4 text-sm">
      <p className="font-medium">
        <Bot className={icon} /> This card belongs to the demo maker
      </p>
      <p className="text-xs text-muted-foreground">
        A throwaway account run by this site plays the maker, so one wallet can walk the whole track. It stakes {gen(stakeOf(o.priceAtto))} of its
        own credit and the 30-minute delivery window starts. You sign nothing for this; it takes about a minute.
      </p>
      <RetroButton type="button" variant="cyan" disabled={d.asking || !!d.hash} onClick={() => void d.ask("accept", { order: o.id })}>
        <Bot className={icon} /> {d.asking ? "Asking" : "Ask the demo maker to accept"}
      </RetroButton>
      {d.error ? <p className="text-xs text-gold" role="alert">{d.error}</p> : null}
      {d.hash ? <TxRail hash={d.hash} label={`The demo maker accepts ${orderName(o.id)}`} onDone={() => d.onDone()} /> : null}
    </div>
  );
}

function DemoDeliver({ order: o, onDone }: { order: Order; onDone: () => void }) {
  const d = useDemoAsk(onDone);
  return (
    <div className="space-y-2 rounded-xl border border-brand-secondary/40 bg-brand-secondary/[0.05] p-4 text-sm">
      <p className="font-medium">
        <Bot className={icon} /> Ask the demo maker to deliver
      </p>
      <p className="text-xs text-muted-foreground">
        Pick the page it names on your order. Each is pinned to a commit of the public repository, so it cannot change before a dispute, and
        each says the verdict a dispute on it should reach for the demo brief. About a minute; you sign nothing.
      </p>
      <ul className="grid gap-2">
        {DEMO_PAGES.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border bg-background/50 p-2">
            <RetroButton type="button" variant="white" disabled={d.asking || !!d.hash} onClick={() => void d.ask("deliver", { order: o.id, page: p.id })}>
              <Send className={icon} /> {p.label}
            </RetroButton>
            <span className={cn("rounded-[4px] border px-1.5 py-0.5 font-mono text-[11px]", p.expect === "delivered" ? "border-keeps/40 text-keeps" : "border-gold/40 text-gold")}>
              should be judged {p.expect.replace("_", " ")}
            </span>
            <a href={p.url} target="_blank" rel="noreferrer" className="text-xs text-brand underline-offset-4 hover:underline">
              read it <ExternalLink className="inline size-3" />
            </a>
            <span className="w-full text-xs text-muted-foreground">{p.why}</span>
          </li>
        ))}
      </ul>
      {d.error ? <p className="text-xs text-gold" role="alert">{d.error}</p> : null}
      {d.hash ? <TxRail hash={d.hash} label={`The demo maker delivers ${orderName(o.id)}`} onDone={() => d.onDone()} /> : null}
    </div>
  );
}

function VerdictReceipt({ order: o }: { order: Order }) {
  const tone = o.verdict === "delivered" ? "border-keeps/40 bg-keeps/10" : o.verdict === "not_delivered" ? "border-gold/40 bg-gold/10" : "border-white/15 bg-white/[0.03]";
  return (
    <div className={cn("space-y-2 rounded-xl border p-4 text-sm", tone)}>
      <p className="font-medium">Verdict: {verdictLabel(o.verdict)}</p>
      <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[9rem_1fr]">
        <dt className="text-muted-foreground">The buyer&apos;s reason</dt>
        <dd className="[overflow-wrap:anywhere]">{o.reason || "not recorded"}</dd>
        <dt className="text-muted-foreground">The two readings</dt>
        <dd>
          <span className="font-mono">{o.deliveryMask || "?"}</span> {maskWords(o.deliveryMask)}
        </dd>
        <dt className="text-muted-foreground">Page text read</dt>
        <dd className="break-all font-mono">{o.pageFp ? "sha256 " + o.pageFp : "no text"}</dd>
        <dt className="text-muted-foreground">To the maker</dt>
        <dd className="font-mono">{gen(o.toMakerAtto)}</dd>
        <dt className="text-muted-foreground">To the buyer</dt>
        <dd className="font-mono">{gen(o.toBuyerAtto)}</dd>
        <dt className="text-muted-foreground">Stake {gen(o.stakeAtto)}</dt>
        <dd>to the {o.stakeTo === o.buyer ? "buyer's" : "maker's"} credit</dd>
        <dt className="text-muted-foreground">Bond {gen(o.disputeBondAtto)}</dt>
        <dd>to the {o.bondTo === o.maker ? "maker's" : "buyer's"} credit</dd>
      </dl>
    </div>
  );
}
