// The fee quote every write carries (lib/fees.ts) and the end of a transaction (lib/rpc.ts isDone):
//
//   node --test tests/unit/fees.test.mjs

import test from "node:test";
import assert from "node:assert/strict";

import { FEE_TIMEUNITS, NO_FEE_QUOTE, quoteFees } from "../../lib/fees.ts";
import { decodeTx, isDone } from "../../lib/rpc.ts";

const none = () => Promise.resolve();

test("a quote asks for 600 time units each and passes the distribution and value on", async () => {
  let asked = null;
  const q = await quoteFees({ estimateTransactionFees: async (a) => ((asked = a), { distribution: { d: 1 }, feeValue: 5n }) }, none);
  assert.deepEqual(asked, { leaderTimeunitsAllocation: FEE_TIMEUNITS, validatorTimeunitsAllocation: FEE_TIMEUNITS });
  assert.equal(FEE_TIMEUNITS, 600n);
  assert.deepEqual(q, { distribution: { d: 1 }, feeValue: 5n });
});

test("no quote, a zero quote or a disabled policy is never invented: three tries, then a refusal", async () => {
  let n = 0;
  await assert.rejects(quoteFees({ estimateTransactionFees: async () => (n++, { distribution: {}, feeValue: 0n }) }, none), { message: NO_FEE_QUOTE });
  assert.equal(n, 3);
  await assert.rejects(quoteFees({ estimateTransactionFees: async () => ({ distribution: {}, feeValue: 1n, policy: { enabled: false } }) }, none), { message: NO_FEE_QUOTE });
  let m = 0;
  const ok = await quoteFees({ estimateTransactionFees: async () => { if (m++ === 0) throw new Error("down"); return { distribution: {}, feeValue: 2n }; } }, none);
  assert.equal(ok.feeValue, 2n);
});

test("a transaction is done once FINALIZED with its execution result, or at once when undetermined or cancelled", () => {
  const ok = decodeTx({ status: "FINALIZED", txExecutionResultName: "FINISHED_WITH_RETURN", consensus_data: { votes: { a: "agree", b: "agree", c: "agree" } } });
  assert.equal(ok.execution, "FINISHED_WITH_RETURN");
  assert.equal(ok.exec, "SUCCESS");
  assert.equal(isDone(ok), true);
  const err = decodeTx({ status: "FINALIZED", txExecutionResultName: "FINISHED_WITH_ERROR" });
  assert.equal(err.exec, "ERROR");
  assert.equal(isDone(decodeTx({ status: "ACCEPTED" })), false);
  assert.equal(isDone(decodeTx({ status: "CANCELED" })), true);
});
