// The delivery track in words (lib/delivery.ts), per stage and per viewer, at a given chain second:
//
//   node --test tests/unit/delivery.test.mjs
//
// Every waiting moment must answer what is happening, how long, whether you act, whether you can leave and
// where the money is; a window that has passed changes the stage, so the clock is part of every case.

import test from "node:test";
import assert from "node:assert/strict";

import { deliveryState, maskWords, notReadWords, stageOf, trackStep } from "../../lib/delivery.ts";

const GEN = 10n ** 18n;
const T = 1_800_000_000;
const order = (over = {}) => ({
  id: "O7", card: "C5", buyer: "0xb", maker: "0xm", brief: "x", briefDigest: "", outcome: "exact", mask: "100", tier: 1,
  priceAtto: String(GEN), paidAtto: String(3n * GEN), refundedAtto: String(2n * GEN), bondPaidAtto: "0", status: "booked", line: "",
  at: T - 100, settledAt: 0, stakeAtto: "0", acceptedAt: 0, deliverBy: 0, url: "", deliveredAt: 0, reviewUntil: 0, disputeBondAtto: "0",
  reason: "", verdict: "", deliveryMask: "", pageFp: "", fetchFailures: 0, toMakerAtto: "0", toBuyerAtto: "0", stakeTo: "", bondTo: "",
  settledBy: "", ...over,
});
const accepted = (over = {}) => order({ status: "accepted", stakeAtto: String(GEN / 10n), acceptedAt: T, deliverBy: T + 1800, ...over });
const delivered = (over = {}) => accepted({ status: "delivered", url: "https://example.com/w", deliveredAt: T + 60, reviewUntil: T + 960, ...over });

const FIVE = ["happening", "howLong", "act", "leave", "money"];

test("every stage, for every viewer, answers all five questions", () => {
  const cases = [order(), accepted(), delivered(), order({ status: "released" }), order({ status: "judged", verdict: "unclear" }), order({ status: "reclaimed" })];
  for (const o of cases)
    for (const v of ["buyer", "maker", "other", "nobody"])
      for (const now of [T, T + 5000]) {
        const s = deliveryState(o, v, now);
        for (const k of FIVE) assert.ok(s[k].length > 10, `${o.status}/${v}/${k}`);
      }
});

test("the stage follows the chain clock: a passed deadline makes an accepted order overdue and a delivered one ready to settle", () => {
  assert.equal(stageOf(accepted(), T + 1799), "due");
  assert.equal(stageOf(accepted(), T + 1800), "overdue");
  assert.equal(stageOf(delivered(), T + 959), "review");
  assert.equal(stageOf(delivered(), T + 960), "review_over");
  assert.equal(stageOf(order({ status: "settled" }), T), "settled");
});

test("a running window carries its countdown", () => {
  const s = deliveryState(accepted(), "buyer", T + 600);
  assert.equal(s.deadline, T + 1800);
  assert.equal(s.left, 1200);
  assert.match(s.howLong, /20 min 0 s left for the maker to deliver/);
  const r = deliveryState(delivered(), "buyer", T + 900);
  assert.equal(r.left, 60);
  assert.match(r.act, /^You: read the page/);
});

test("who must act is said per viewer", () => {
  assert.match(deliveryState(order(), "maker", T).act, /^You: accept/);
  assert.match(deliveryState(order(), "buyer", T).act, /^Nothing is needed from you/);
  assert.match(deliveryState(accepted(), "maker", T).act, /^You: deliver/);
  assert.match(deliveryState(accepted(), "buyer", T + 2000).act, /^You: reclaim/);
  assert.match(deliveryState(delivered(), "other", T + 2000).act, /settle/);
  assert.equal(deliveryState(order({ status: "released" }), "buyer", T).act, "Nothing is needed from anyone.");
});

test("the money line says where the escrow and the stake are", () => {
  assert.match(deliveryState(order(), "buyer", T).money, /^1 GEN is in escrow/);
  assert.match(deliveryState(accepted(), "maker", T).money, /your stake of 0.1 GEN is held/);
  const nd = deliveryState(order({ status: "judged", verdict: "not_delivered", toBuyerAtto: String(GEN), stakeAtto: String(GEN / 10n), disputeBondAtto: String(GEN / 10n) }), "buyer", T);
  assert.match(nd.money, /1 GEN went back to you, with the maker's stake of 0.1 GEN and the dispute bond of 0.1 GEN to your credit/);
  const d = deliveryState(order({ status: "judged", verdict: "delivered", toMakerAtto: String(GEN), stakeAtto: String(GEN / 10n), disputeBondAtto: String(GEN / 10n) }), "maker", T);
  assert.match(d.money, /1 GEN went to you/);
});

test("the track steps and the mask words", () => {
  assert.deepEqual(["booked", "accepted", "delivered", "judged", "refunded"].map(trackStep), [1, 2, 3, 4, 4]);
  assert.match(maskWords("DD"), /terms first: delivered\. Asked with the page first: delivered/);
  assert.match(maskWords("ND"), /terms first: not delivered/);
  assert.match(maskWords("--"), /not with readable text/);
  assert.match(maskWords("!!"), /could not fetch/);
});

test("a dispute that read nothing says nothing was taken and to try again inside the window", () => {
  assert.match(notReadWords(0), /nothing was read and nothing was taken.*Try again inside the review window/);
  assert.match(notReadWords(1), /no bond was taken.*still delivered/);
});
