// The delivery track of one order in plain words, for whoever is looking, at a given chain second.
//
// Every in-between moment answers the same five questions (what is happening and who it waits for, how
// long, whether the viewer must act now, whether they can leave, where the money is), so nobody watching
// a window run thinks the page is stuck. Pure: node runs it in tests/unit with no network and no browser.

import type { Order, OrderStatus, Verdict } from "./chain.ts";
import type { Viewer } from "./words.ts";
import { gen, span } from "./format.ts";

export type Stage =
  | "booked"
  | "due"
  | "overdue"
  | "review"
  | "review_over"
  | "released"
  | "settled"
  | "judged"
  | "reclaimed"
  | "declined"
  | "cancelled"
  | "refunded"
  | "unknown";

export type DeliveryState = {
  stage: Stage;
  /** a few words for the panel's heading */
  title: string;
  /** what is happening and who it waits for */
  happening: string;
  /** how long, with the countdown when a window runs */
  howLong: string;
  /** whether anything is needed from the viewer now */
  act: string;
  /** whether the viewer may leave, and where the thing will be when they come back */
  leave: string;
  /** where the money is right now */
  money: string;
  /** the chain second the running window ends, 0 when none runs */
  deadline: number;
  /** seconds left on that window, 0 when none runs or it has passed */
  left: number;
};

/** The step of the five-step track an order is on: 1 booked, 2 accepted, 3 delivered, 4 ended. */
export function trackStep(status: OrderStatus): number {
  switch (status) {
    case "booked":
      return 1;
    case "accepted":
      return 2;
    case "delivered":
      return 3;
    case "":
      return 0;
    default:
      return 4;
  }
}

/** The stage an order is in at chain second `now`: a window that has passed changes what may be done. */
export function stageOf(o: Pick<Order, "status" | "deliverBy" | "reviewUntil">, now: number): Stage {
  switch (o.status) {
    case "booked":
      return "booked";
    case "accepted":
      return o.deliverBy > 0 && now >= o.deliverBy ? "overdue" : "due";
    case "delivered":
      return o.reviewUntil > 0 && now >= o.reviewUntil ? "review_over" : "review";
    case "released":
    case "settled":
    case "judged":
    case "reclaimed":
    case "declined":
    case "cancelled":
    case "refunded":
      return o.status;
    default:
      return "unknown";
  }
}

const LEAVE_CHAIN = "You can close this page: the order lives on the contract, and this page reads it again from the chain when you come back.";

/** A verdict in words. */
export function verdictLabel(v: Verdict): string {
  return v === "delivered" ? "Delivered" : v === "not_delivered" ? "Not delivered" : v === "unclear" ? "Unclear" : "No verdict";
}

/** What the two letters of a dispute's mask, or a mark in their place, say. */
export function maskWords(mask: string): string {
  const one = (c: string) => (c === "D" ? "delivered" : c === "N" ? "not delivered" : c === "U" ? "unclear" : c === "?" ? "no readable answer" : `"${c}"`);
  if (mask === "--") return "The page answered, but not with readable text: nothing was delivered there.";
  if (mask === "++") return "The page holds more text than is ever judged whole, so it was not judged at all.";
  if (mask === "!!") return "The network could not fetch the page.";
  if (mask.length === 2) return `Asked with the terms first: ${one(mask[0])}. Asked with the page first: ${one(mask[1])}.`;
  return mask ? `Stored mark ${mask}.` : "";
}

/** Who someone is to the viewer, for a sentence: "you" or "the buyer" / "the maker". */
const who = (viewer: Viewer, role: "buyer" | "maker") => (viewer === role ? "you" : `the ${role}`);
const whose = (viewer: Viewer, role: "buyer" | "maker") => (viewer === role ? "your" : `the ${role}'s`);

export function deliveryState(o: Order, viewer: Viewer, now: number): DeliveryState {
  const stage = stageOf(o, now);
  const price = gen(o.priceAtto);
  const stake = gen(o.stakeAtto);
  const base = { stage, deadline: 0, left: 0 };
  switch (stage) {
    case "booked":
      return {
        ...base,
        title: "Booked: waiting for the maker",
        happening: `The brief is priced at ${price} and booked. It waits for the maker to accept (staking a tenth of the price from credit, after which the work is due within 30 minutes) or to decline.`,
        howLong: "No deadline runs yet: the 30-minute delivery window starts when the maker accepts.",
        act:
          viewer === "buyer"
            ? "Nothing is needed from you. You may cancel and take the price back while the maker has not accepted."
            : viewer === "maker"
              ? "You: accept (needs credit of a tenth of the price) or decline."
              : "Nothing: only the maker or the buyer can move a booked order.",
        leave: LEAVE_CHAIN,
        money: `${price} is in escrow on the contract. Nobody has staked anything yet.`,
      };
    case "due": {
      const left = Math.max(0, o.deliverBy - now);
      return {
        ...base,
        deadline: o.deliverBy,
        left,
        title: "Accepted: waiting for the delivery",
        happening: `The maker accepted and staked ${stake}. The work is due as one https page that the maker names on the order.`,
        howLong: `${span(left)} left for the maker to deliver.`,
        act:
          viewer === "maker"
            ? "You: deliver the page before the countdown ends, or decline to send the price back (your stake comes back to your credit)."
            : viewer === "buyer"
              ? "Nothing is needed from you now. If the countdown ends with nothing delivered, you may reclaim the price and the maker's stake."
              : "Nothing: the maker delivers, and only the buyer may reclaim after the deadline.",
        leave: `${LEAVE_CHAIN} The countdown runs on the chain's clock whether this page is open or not.`,
        money: `${price} is in escrow and ${whose(viewer, "maker")} stake of ${stake} is held on the order.`,
      };
    }
    case "overdue":
      return {
        ...base,
        title: "Overdue: nothing was delivered in time",
        happening: "The 30-minute delivery window ended with nothing delivered. The maker can no longer deliver; they may still decline.",
        howLong: "No window runs now: the buyer may reclaim whenever they choose.",
        act:
          viewer === "buyer"
            ? `You: reclaim, and ${price} comes back to you with the maker's stake of ${stake} added to your credit.`
            : viewer === "maker"
              ? "You may decline, which sends the price back and returns your stake to your credit, before the buyer reclaims."
              : "Nothing: only the buyer may reclaim.",
        leave: LEAVE_CHAIN,
        money: `${price} is still in escrow and the stake of ${stake} is still held on the order.`,
      };
    case "review": {
      const left = Math.max(0, o.reviewUntil - now);
      return {
        ...base,
        deadline: o.reviewUntil,
        left,
        title: "Delivered: the buyer's review window is open",
        happening: `The maker named the page that holds the work. ${viewer === "buyer" ? "You" : "The buyer"} may release the price, or dispute the delivery with a short reason and a bond of ${gen(o.disputeBondAtto !== "0" ? o.disputeBondAtto : o.stakeAtto)} from credit.`,
        howLong: `${span(left)} left in the review window. After it, anybody may settle and the maker is paid.`,
        act:
          viewer === "buyer"
            ? "You: read the page, then release or dispute before the window ends. Doing nothing pays the maker once it ends."
            : viewer === "maker"
              ? "Nothing is needed from you. You are paid on a release, on a settle after the window, or on a delivered verdict."
              : "Nothing: only the buyer may release or dispute; anybody may settle once the window ends.",
        leave: `${LEAVE_CHAIN} The window closes on the chain's clock whether this page is open or not.`,
        money: `${price} is in escrow and ${whose(viewer, "maker")} stake of ${stake} is held on the order.`,
      };
    }
    case "review_over":
      return {
        ...base,
        title: "Review window over: ready to settle",
        happening: "The review window ended with no dispute carried, so the delivery stands. Anybody may settle the order: the maker is paid and the stake goes back to the maker's credit.",
        howLong: "No window runs now: settling takes one transaction, about a minute.",
        act:
          viewer === "buyer"
            ? "You may still release, which pays the maker the same way. A dispute is no longer possible."
            : "You may settle it: the call pays nobody but the maker, and anybody may make it.",
        leave: LEAVE_CHAIN,
        money: `${price} is still in escrow until someone settles or releases.`,
      };
    case "released":
      return done(base, "Released: the maker is paid", `${who(viewer, "buyer") === "you" ? "You" : "The buyer"} released the delivery. ${price} went to the maker and the stake of ${stake} back to ${whose(viewer, "maker")} credit.`);
    case "settled":
      return done(base, "Settled after the review window", `The review window passed with no dispute and the order was settled. ${price} went to the maker and the stake of ${stake} back to ${whose(viewer, "maker")} credit.`);
    case "reclaimed":
      return done(base, "Reclaimed: nothing was delivered", `Nothing was delivered by the deadline, so ${who(viewer, "buyer")} took back ${price}, and the maker's stake of ${stake} went to ${whose(viewer, "buyer")} credit.`);
    case "declined":
      return done(base, "Declined: the buyer is refunded", `The maker declined, so ${price} went back to the buyer${o.stakeAtto !== "0" ? ` and the stake of ${stake} back to the maker's credit` : ""}.`);
    case "cancelled":
      return done(base, "Cancelled: the buyer is refunded", `The buyer cancelled before the maker accepted and took back ${price}.`);
    case "refunded":
      return done(base, "Refunded in the quote", "No tier priced this brief, so everything the buyer sent came back in the same transaction and nothing was ever held.");
    case "judged":
      return done(base, `Judged: ${verdictLabel(o.verdict).toLowerCase()}`, judgedMoney(o, viewer));
    default:
      return done(base, "Unknown state", "This order's status is not one this page knows.");
  }
}

function done(base: Pick<DeliveryState, "stage" | "deadline" | "left">, title: string, money: string): DeliveryState {
  return {
    ...base,
    title,
    happening: "The order is over. Nobody has anything left to do on it.",
    howLong: "Nothing is running.",
    act: "Nothing is needed from anyone.",
    leave: "You can leave: this receipt stays on the contract.",
    money: money + " Payments land in the wallets a few seconds after the transaction is final; credit stays on the contract until its owner withdraws it.",
  };
}

/** Where a judged order's money went. */
export function judgedMoney(o: Order, viewer: Viewer): string {
  const stake = gen(o.stakeAtto);
  const bond = gen(o.disputeBondAtto);
  const toMaker = gen(o.toMakerAtto);
  const toBuyer = gen(o.toBuyerAtto);
  switch (o.verdict) {
    case "delivered":
      return `The page delivers what the booked tier promises. ${toMaker} went to ${who(viewer, "maker")}, with the buyer's dispute bond of ${bond} and the stake of ${stake} to ${whose(viewer, "maker")} credit.`;
    case "not_delivered":
      return `The page does not deliver what the booked tier promises. ${toBuyer} went back to ${who(viewer, "buyer")}, with the maker's stake of ${stake} and the dispute bond of ${bond} to ${whose(viewer, "buyer")} credit.`;
    case "unclear":
      return `The reading did not settle either way, so the escrow was split: ${toMaker} to the maker and ${toBuyer} to the buyer. The stake of ${stake} went back to the maker's credit and the bond of ${bond} back to the buyer's.`;
    default:
      return "The order was judged.";
  }
}

/** A dispute that came back ok:false: nothing was read and nothing was taken. */
export function notReadWords(fetchFailures: number): string {
  if (fetchFailures > 0)
    return "The network could not fetch the delivery page, so nothing was judged and no bond was taken. The order is still delivered. You may dispute again inside the review window; one more round like this one decides not delivered.";
  return "No model could be reached for this dispute, so nothing was read and nothing was taken. The order is still delivered. Try again inside the review window.";
}
