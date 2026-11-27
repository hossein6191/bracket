// The demo maker's script (lib/demo-maker.ts): which cards are its own, when it may accept or deliver,
// and that every page it may name is a commit-pinned address the contract accepts.
//
//   node --test tests/unit/demo-maker.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

import { DEMO_CARDS, DEMO_PAGES, acceptProblem, deliverProblem, demoBrief, demoRef, isDemoCard, pickDemoCards, tiersJsonOf } from "../../lib/demo-maker.ts";

const BOT = "0xcc2dcedea395356680babdeeaffb91eba0840cb1";
const card = (id, spec, over = {}) => ({
  id, maker: BOT, title: spec.title, ladder: spec.ladder, tiers: spec.tiers.map((t) => ({ text: t.text, priceAtto: t.priceAtto.toString() })),
  open: true, frozen: false, ...over,
});
const [TR, ED] = DEMO_CARDS;
const CARDS = { translation: "C5", editing: "C6" };
const order = (over = {}) => ({ id: "O9", card: "C5", maker: BOT, status: "booked", deliverBy: 0, ...over });

test("the newest open, unfrozen copy of each card is picked; another maker's copy never is", () => {
  const rows = [card("C5", TR), card("C6", ED), card("C7", TR, { frozen: true }), card("C8", TR, { maker: "0x1" }), card("C3", TR)];
  assert.deepEqual(pickDemoCards(rows, BOT), { translation: "C5", editing: "C6" });
  assert.deepEqual(pickDemoCards([card("C5", TR, { open: false })], BOT), { translation: "", editing: "" });
  assert.equal(isDemoCard(card("C5", TR, { tiers: [] }), TR, BOT), false);
});

test("the cards are the version 1 demo cards: 1/2/3 GEN with no overlap, and a 0.5/1.5/3 ladder", () => {
  assert.deepEqual(JSON.parse(tiersJsonOf(TR)).map((t) => t.price), ["1000000000000000000", "2000000000000000000", "3000000000000000000"]);
  assert.deepEqual(JSON.parse(tiersJsonOf(ED)).map((t) => t.price), ["500000000000000000", "1500000000000000000", "3000000000000000000"]);
  assert.equal(TR.ladder, false);
  assert.equal(ED.ladder, true);
});

test("it accepts only a booked order on its own translation card", () => {
  assert.equal(acceptProblem(order(), BOT, CARDS), "");
  assert.match(acceptProblem(order({ card: "C6" }), BOT, CARDS), /only works orders on its translation card, C5/);
  assert.match(acceptProblem(order({ maker: "0x1" }), BOT, CARDS), /not on one of the demo maker's cards/);
  assert.match(acceptProblem(order({ status: "accepted" }), BOT, CARDS), /is accepted/);
  assert.match(acceptProblem(null, BOT, CARDS), /no such order/);
});

test("it delivers only a known page on an accepted order before the deadline", () => {
  const a = order({ status: "accepted", deliverBy: 2000 });
  assert.equal(deliverProblem(a, BOT, CARDS, "spanish", 1999), "");
  assert.match(deliverProblem(a, BOT, CARDS, "spanish", 2000), /deadline .* has passed/);
  assert.match(deliverProblem(a, BOT, CARDS, "nope", 1000), /Pick one/);
  assert.match(deliverProblem(order(), BOT, CARDS, "spanish", 1000), /delivers only an accepted order/);
});

test("every page is pinned to a full commit and passes the contract's address rule", () => {
  for (const p of DEMO_PAGES) {
    assert.match(p.url, /^https:\/\/raw\.githubusercontent\.com\/hossein6191\/bracket\/[0-9a-f]{40}\/deliveries\/[a-z-]+\.html$/);
    assert.ok(p.url.length <= 300);
  }
  assert.deepEqual(DEMO_PAGES.map((p) => p.expect), ["delivered", "not_delivered", "not_delivered"]);
});

test("the demo brief is new each time and fits the brief caps", () => {
  const a = demoBrief(demoRef(0.1));
  const b = demoBrief(demoRef(0.9));
  assert.notEqual(a, b);
  for (const t of [a, b]) {
    assert.ok(t.length >= 20 && t.length <= 1200);
    assert.match(t, /^[\x20-\x7e]+$/);
    assert.doesNotMatch(t, /[<>]/);
  }
  assert.equal(demoRef(0), "BR-1000");
  assert.equal(demoRef(1), "BR-9999");
});
