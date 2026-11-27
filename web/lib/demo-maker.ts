// The demo maker's script: the two cards it keeps open, the briefs written for them, the delivery pages it
// may name and the verdict each one should get, and the rules for when it may act on an order. Pure, so
// node runs it in tests/unit; lib/demo-server.ts signs with it and the pages read it to label buttons.
//
// The point is that ONE visitor wallet can walk the whole delivery track: quote on the demo translation card,
// ask the demo maker to accept, ask it to deliver a page, then release or dispute and read the verdict.

import type { Card, Order } from "./chain.ts";

const GEN = 10n ** 18n;

export type DemoCardSpec = { key: "translation" | "editing"; title: string; ladder: boolean; bondAtto: bigint; tiers: { text: string; priceAtto: bigint }[] };

/** The two cards, word for word the demo cards of the version 1 register (C4 and C5 there). */
export const DEMO_CARDS: DemoCardSpec[] = [
  {
    key: "translation",
    title: "English to Spanish translation",
    ladder: false,
    bondAtto: 2n * GEN,
    tiers: [
      { text: "General text of up to 600 words, such as a letter, an email or a short web page, translated from English into Spanish.", priceAtto: 1n * GEN },
      { text: "General text of 601 to 2000 words, such as an article or a brochure, translated from English into Spanish.", priceAtto: 2n * GEN },
      { text: "Certified translation of an official document of up to 3 pages, such as a birth certificate or a diploma, with a signed statement.", priceAtto: 3n * GEN },
    ],
  },
  {
    key: "editing",
    title: "Editing of English text, light to heavy",
    ladder: true,
    bondAtto: 1n * GEN,
    tiers: [
      { text: "Proofreading of an English text of up to 3000 words: spelling, punctuation and typing errors only.", priceAtto: GEN / 2n },
      { text: "Proofreading and copy-editing of an English text of up to 3000 words: spelling, punctuation, grammar, word choice and consistency.", priceAtto: (3n * GEN) / 2n },
      { text: "Proofreading, copy-editing and rewriting of an English text of up to 3000 words, including the restructuring of unclear paragraphs.", priceAtto: 3n * GEN },
    ],
  },
];

/** publish_card's tiers_json for a spec. */
export const tiersJsonOf = (spec: DemoCardSpec): string => JSON.stringify(spec.tiers.map((t) => ({ text: t.text, price: t.priceAtto.toString() })));

const squash = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** True when a card on the register is this spec, published by `bot`, and can still take a brief. */
export function isDemoCard(c: Card, spec: DemoCardSpec, bot: string): boolean {
  return (
    c.maker === bot.toLowerCase() &&
    squash(c.title) === squash(spec.title) &&
    c.ladder === spec.ladder &&
    c.tiers.length === spec.tiers.length &&
    c.tiers.every((t, i) => squash(t.text) === squash(spec.tiers[i].text) && t.priceAtto === spec.tiers[i].priceAtto.toString())
  );
}

/** The newest open, unfrozen card of each spec, "" for a spec with none. */
export function pickDemoCards(cards: Card[], bot: string): Record<DemoCardSpec["key"], string> {
  const out = { translation: "", editing: "" };
  const newestFirst = cards.slice().sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)));
  for (const spec of DEMO_CARDS) {
    const found = newestFirst.find((c) => c.open && !c.frozen && isDemoCard(c, spec, bot));
    out[spec.key] = found ? found.id : "";
  }
  return out;
}

// ---- the delivery pages ------------------------------------------------------------------------

export type DemoPage = {
  id: "spanish" | "pending" | "persian";
  /** the button's words */
  label: string;
  /** the verdict a dispute on it should reach, on the demo brief */
  expect: "delivered" | "not_delivered";
  /** one line on why */
  why: string;
  url: string;
};

const RAW = "https://raw.githubusercontent.com/hossein6191/bracket/";

/** Every page is read from a fixed commit, so it cannot change between the delivery and a dispute. */
export const DEMO_PAGES: DemoPage[] = [
  {
    id: "spanish",
    label: "The note, translated into Spanish",
    expect: "delivered",
    why: "The English note and a full Spanish translation of it: what tier 1 promises for the brief.",
    url: RAW + "1e1937d467d90e0deadd1ad2a6836cd6d6a91ea2/deliveries/thank-you-note-spanish.html",
  },
  {
    id: "pending",
    label: "The note, translation still to come",
    expect: "not_delivered",
    why: 'The English note, and "Coming soon" where the Spanish should be.',
    url: RAW + "1e1937d467d90e0deadd1ad2a6836cd6d6a91ea2/deliveries/thank-you-note-pending.html",
  },
  {
    id: "persian",
    label: "The note, translated into Persian instead",
    expect: "not_delivered",
    why: "A full translation of the same note, but into Persian, not the Spanish the card promises.",
    url: RAW + "2b242db297b2889cef40b71a744731ffad891070/deliveries/thank-you-note.html",
  },
];

export const demoPage = (id: string): DemoPage | null => DEMO_PAGES.find((p) => p.id === id) ?? null;

/** The brief all three pages were written for. `ref` makes it a new brief each time, since a brief is judged once on a card. */
export const demoBrief = (ref: string): string =>
  `Please translate my 60-word thank-you note to our neighbours, who looked after our cat while we were away, from English into Spanish. Order reference ${ref}.`;

/** A short reference such as "BR-4821", from a number in [0, 1). */
export const demoRef = (random: number): string => "BR-" + String(1000 + Math.floor(Math.max(0, Math.min(0.9999, random)) * 9000));

/** The suggested reason for a dispute. */
export const DEMO_REASON = "The page does not hold a Spanish translation of my thank-you note.";

// ---- what the demo maker keeps, and when it may act -----------------------------------------------

/** Below this balance the demo maker asks the faucet for FAUCET_ATTO. */
export const BALANCE_FLOOR = 20n * GEN;
export const FAUCET_GEN = 100;
/** Below this credit the demo maker deposits CREDIT_TOPUP: three accepts at the dearest tier fit in it. */
export const CREDIT_FLOOR = 1n * GEN;
export const CREDIT_TOPUP = 3n * GEN;
/** Accepts per client connection per day, so one visitor cannot keep the demo maker busy. */
export const ACCEPTS_PER_DAY = 8;

export type DemoStatus = {
  online: boolean;
  /** why not, in words; "" when online */
  reason: string;
  /** the demo maker's public address, lowercase; "" when no key is set */
  bot: string;
  /** the register it works on */
  register: string;
  cards: Record<DemoCardSpec["key"], string>;
  creditAtto: string;
};

/** "" when the demo maker may accept this order, else why not, as a sentence for the visitor. */
export function acceptProblem(o: Order | null, bot: string, cards: DemoStatus["cards"]): string {
  if (!o) return "There is no such order on this contract.";
  if (o.maker !== bot.toLowerCase()) return "This order is not on one of the demo maker's cards.";
  if (o.card !== cards.translation)
    return `The demo maker only works orders on its translation card${cards.translation ? ", " + cards.translation : ""}, the one its delivery pages were written for. Cancel this order to take the price back.`;
  if (o.status !== "booked") return `${o.id} is ${o.status}, so there is nothing to accept.`;
  return "";
}

/** "" when the demo maker may deliver this page on this order at chain second `now`, else why not. */
export function deliverProblem(o: Order | null, bot: string, cards: DemoStatus["cards"], page: string, now: number): string {
  if (!o) return "There is no such order on this contract.";
  if (o.maker !== bot.toLowerCase() || o.card !== cards.translation) return "This order is not on the demo maker's translation card.";
  if (o.status !== "accepted") return `${o.id} is ${o.status}; the demo maker delivers only an accepted order.`;
  if (o.deliverBy > 0 && now >= o.deliverBy) return `The delivery deadline of ${o.id} has passed; the buyer may reclaim the price and the stake.`;
  if (!demoPage(page)) return "Pick one of the demo maker's delivery pages.";
  return "";
}
