/* Bracket, contract version 2, against GenLayer Studio (chain 61999, Studio v0.123, GenVM v0.4), with throwaway
 * accounts. Deploys its own copies of both contracts.
 *
 *   npm ci                                                  # genlayer-js 2.0.0, pinned by package-lock.json
 *   COMMIT=<sha> node tests/on_chain/smoke.mjs               # the whole run; COMMIT pins the delivery pages
 *   RESUME=1 node tests/on_chain/smoke.mjs                  # continue a run that was cut off
 *
 * Every deploy and write carries the fees quoted by estimateTransactionFees(); every transaction is checked for
 * its status (FINALIZED) and its execution result; what a transaction cost its sender is read from its own fee
 * accounting, so every balance is checked to the atto, fees included.
 *
 * Four generated accounts: M, a translator who publishes the cards; B1 and B2, buyers; S, a stranger.
 *
 *   A  deploy Bracket and the Listing shelf bound to it; refusals of a deposit of nothing and of a thin bond;
 *      C1 (English to Persian, three tiers, 2 GEN bond) and the ladder C2 (1 GEN bond); both featured.
 *   B  six briefs that tier 1 covers, each booked at 2 GEN; refusals that ask no model (own card, wrong amount,
 *      a brief already judged, an accept without credit); credit deposited for stakes and dispute bonds.
 *   C  M accepts all six, staking 0.2 GEN of credit on each, and delivers five pages read from deliveries/ at
 *      COMMIT: B1 releases one; B1 disputes a real translation (delivered), a placeholder (not_delivered); B2
 *      disputes a translation in Latin letters (meant to be unclear). Stranger refusals on every call.
 *   D  the pricing outcomes while the windows run: outside, a product page that may not hold still, the
 *      overlap (ambiguous, C1 frozen), a frozen card refused, the ladder booked at its narrowest tier.
 *   E  the flag on C1 moves the shelf stake to S.
 *   F  S settles the order whose review window passed; B2 reclaims the order never delivered.
 *   G  C2 closed and dropped from the shelf at once, every stake, bond and credit returned.
 *   H  views, the deployed code read back byte for byte, both balances zero, and every account against the
 *      money table less its own fees.
 *   I  one more delivery on a card of its own, C3: a certified translation whose signed statement is only an
 *      image (read at COMMIT2); a card declared a ladder that is not one, C4, on which a brief reads as a broken
 *      run (unclear); then everything closed and the money table checked again over the whole run.
 */
import { createClient, createAccount, generatePrivateKey } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { getAddress } from "viem";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RPC = "https://studio.genlayer.com/api";
const STATE = process.env.STATE || join(tmpdir(), "bracket-v2-smoke-state.json");
const RECORD = process.env.RECORD || STATE.replace(/\.json$/, "") + "-record.json";
const FILE = new URL("../../contracts/bracket.py", import.meta.url);
const FFILE = new URL("../../contracts/fixtures/listing.py", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(11, 19);
const rpc = async (m, p) => {
  let last;
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(RPC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) });
      const j = await r.json();
      if (j.error && (j.error.code === -32029 || j.error.code === -32429 || r.status === 429)) { await sleep(((j.error.data?.retry_after_seconds) || 20) * 1000); continue; }
      if (j.error) { last = new Error(m + ": " + JSON.stringify(j.error).slice(0, 200)); await sleep(6000); continue; }
      return j.result;
    } catch (e) { last = e; await sleep(4000); }
  }
  throw last;
};
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? "  - " + d : ""}`); return !!c; };
const GEN = 10n ** 18n;
const tally = (v) => `${v.agree} agree, ${v.disagree} disagree, ${v.idle} idle`;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const need = (v, what) => { if (!v) { console.log(`stopping: ${what} was not in the receipt; nothing is assumed`); process.exit(2); } return v; };

// ---------- state: keys, addresses and every step already made survive a cut-off run ----------
const st = existsSync(STATE) && process.env.RESUME ? JSON.parse(readFileSync(STATE, "utf8")) : {};
st.keys = st.keys || {}; st.steps = st.steps || {}; st.views = st.views || {}; st.order = st.order || []; st.ids = st.ids || {}; st.when = st.when || {}; st.fees = st.fees || {};
// one process per state file: two runs of the same state would send every step twice
const LOCK = STATE + ".lock";
if (existsSync(LOCK)) { const pid = Number(readFileSync(LOCK, "utf8")); let alive = false; try { process.kill(pid, 0); alive = true; } catch (e) {} if (alive) { console.log(`another run (pid ${pid}) holds ${STATE}; stopping before sending anything`); process.exit(2); } }
writeFileSync(LOCK, String(process.pid));
const SOURCE_SHA = sha(Buffer.concat([readFileSync(FILE), readFileSync(FFILE)]));
if (st.source_sha256 && st.source_sha256 !== SOURCE_SHA) {
  console.log(`the state file ${STATE} belongs to a run of another contract file; start a fresh run without RESUME, or name another STATE`);
  process.exit(2);
}
st.source_sha256 = SOURCE_SHA;
const save = () => {
  writeFileSync(STATE, JSON.stringify(st, null, 1));
  const { keys, ...shown } = st;     // the record carries no key
  writeFileSync(RECORD, JSON.stringify(shown, null, 1));
};
const ROLES = {
  m: "a translator: publishes the rate cards, features them, accepts, delivers, closes",
  b1: "the first buyer: releases one delivery, disputes two, finds the overlap",
  b2: "the second buyer: disputes one delivery, waits out one window, reclaims an order never delivered",
  s: "a stranger who buys nothing: tries what it may not, settles an order whose window passed, ejects the flagged card",
};
const acct = {}, client = {};
for (const k of Object.keys(ROLES)) st.keys[k] = st.keys[k] || generatePrivateKey();
for (const k of Object.keys(ROLES)) { acct[k] = createAccount(st.keys[k]); client[k] = createClient({ chain: studionet, account: acct[k] }); }
const rd = createClient({ chain: studionet });
st.accounts = Object.fromEntries(Object.keys(ROLES).map((k) => [k, getAddress(acct[k].address)]));
const low = (a) => String(a).toLowerCase();
save();

const balance = async (a) => BigInt(await rpc("eth_getBalance", [a, "latest"]) || "0x0");
const nonceOf = async (a) => Number(BigInt(await rpc("eth_getTransactionCount", [a, "latest"]) || "0x0"));
const fundOnce = async (k, whole) => {
  st.funded = st.funded || {};
  if (st.funded[k]) return;
  await rpc("sim_fundAccount", { account_address: getAddress(acct[k].address), amount: whole * 1e18 });   // checksummed; amount in atto, as a number
  for (let i = 0; i < 20 && (await balance(acct[k].address)) === 0n; i++) await sleep(3000);
  st.funded[k] = String(await balance(acct[k].address)); save();
};

// ---------- fees: quoted before every transaction, and read back from every transaction ----------
// estimateTransactionFeesForWrite fails on Studio ("fee below_minimum"); the generic quote works. The time-unit
// allocations are raised to the policy's maximum so a round of six model calls fits; the unused part comes back.
const quote = async (who) => {
  for (let i = 0; ; i++) {
    try {
      const q = await client[who].estimateTransactionFees({ leaderTimeunitsAllocation: 600n, validatorTimeunitsAllocation: 600n });
      if (!q?.policy?.enabled || !q?.distribution || !(q.feeValue > 0n)) throw new Error("no usable fee quote: " + JSON.stringify(q, (k, v) => (typeof v === "bigint" ? String(v) : v)).slice(0, 200));
      return { distribution: q.distribution, feeValue: q.feeValue };
    } catch (e) { if (i >= 8) throw e; await sleep(10000); }
  }
};
// what a transaction cost its sender: paid less refunded, once the fee accounting is settled
const feeOf = async (tx) => {
  for (let i = 0; i < 30; i++) {
    const t = await rpc("eth_getTransactionByHash", [tx]);
    const fa = t?.data?.fee_accounting;
    if (fa && fa.status === "settled" && fa.paid_fee_value !== undefined) return BigInt(fa.paid_fee_value) - BigInt(fa.total_refunded || 0);
    await sleep(4000);
  }
  return null;
};
const addFee = (who, fee) => { st.fees[who] = String(BigInt(st.fees[who] || "0") + (fee ?? 0n)); };

// ---------- transactions ----------
const errText = (e) => String(e?.details || e?.shortMessage || e?.cause?.message || e?.message || e);
// A request the network refused or never received is made again. When the failure is ambiguous the
// sender's nonce says whether the transaction landed after all, and its hash is read back, so nothing is
// ever sent twice.
const sendRaw = async (who, what, make) => {
  const addr = acct[who].address;
  for (let i = 0; ; i++) {
    const n0 = await nonceOf(addr);
    try { return await make(); } catch (e) {
      if (i >= 8) throw e;
      console.log(`      ${what} was not taken (${errText(e).slice(0, 70)}); looking again in 20s`);
      await sleep(20000);
      if ((await nonceOf(addr)) > n0) {
        const list = await rpc("sim_getTransactionsForAddress", [addr]);
        const hit = (list || []).find((t) => low(t.from_address) === low(addr) && Number(t.nonce) === n0);
        if (hit?.hash) return hit.hash;
        throw new Error(what + " landed but its hash could not be read back");
      }
    }
  }
};
const countVotes = (t) => { let a = 0, d = 0, idl = 0; for (const k in (t.consensus_data?.votes || {})) { const v = t.consensus_data.votes[k]; if (v === "agree") a++; else if (v === "disagree") d++; else idl++; } return { agree: a, disagree: d, idle: idl }; };
const wait = async (tx) => {
  let stuck = 0;
  for (let i = 0; i < 900; i++) {
    await sleep(4000);
    const t = await rpc("eth_getTransactionByHash", [tx]);
    if (t?.status === "FINALIZED") {
      const lr = t.consensus_data?.leader_receipt, one = Array.isArray(lr) ? lr[0] : lr;
      let msg = "";
      try { msg = Buffer.from(one.result, "base64").toString("utf8").replace(/[^\x20-\x7e]/g, " ").trim(); } catch (e) {}
      const v = countVotes(t);
      return { tx, msg, status: t.status, exec: t.txExecutionResultName || "", leader: one?.execution_result || "", votes: v, applied: t.result_name === "MAJORITY_AGREE" || v.agree * 2 > v.agree + v.disagree + v.idle, address: t.data?.contract_address || t.to_address || "" };
    }
    // a round no majority carried is final as it stands once it has been left alone for ten minutes
    if (t?.status === "UNDETERMINED" && (stuck = stuck + 1) > 150) return { tx, msg: "UNDETERMINED", status: t.status, exec: "", leader: "", votes: countVotes(t), applied: false, address: "" };
    if (t?.status === "CANCELED") return { tx, msg: "CANCELED", status: t.status, exec: "", leader: "", votes: { agree: 0, disagree: 0, idle: 0 }, applied: false, address: "" };
    if (i > 0 && i % 75 === 0) console.log(`      [${stamp()}] still ${t?.status || "unknown"} after ${Math.round(i * 4 / 60)} minutes: ${tx}`);
  }
  return { tx, msg: "TIMEOUT", status: "TIMEOUT", exec: "", leader: "", votes: { agree: 0, disagree: 0, idle: 0 }, applied: false, address: "" };
};
const jsonOf = (msg) => { const b = String(msg).indexOf("{"); if (b === -1) return null; try { return JSON.parse(String(msg).slice(b)); } catch (e) { return null; } };
const settle = async (a, before, want) => { for (let i = 0; i < 45; i++) { const b = await balance(a); if (b - before === want) return b; await sleep(4000); } return await balance(a); };

// One step: a signed transaction with quoted fees, its status, execution result and tally, what it returned, what
// it cost its sender, and the balances it moved. opt.watch names the roles whose balances are read before and
// after, opt.expect the change each should show apart from fees (a table, or a function of what the call
// returned): the sender's own fee for every try is subtracted from its line. opt.again is how long to wait
// before sending a refused step again.
const call = async (id, who, fn, args = [], opt = {}) => {
  if (!st.steps[id]) { st.steps[id] = { id, who, fn, args: args.map(String), value: String(opt.value || 0n), tries: [] }; st.order.push(id); }
  const rec = st.steps[id];
  if (!rec.done) {
    if (!rec.before) { rec.before = {}; for (const k of opt.watch || []) rec.before[k] = String(await balance(acct[k].address)); save(); }
    for (;;) {
      if (!rec.pending) {
        const fees = await quote(who);
        const at = opt.at === "listing" ? st.listing : st.contract;
        rec.pending = await sendRaw(who, fn, () => client[who].writeContract({ address: need(at, "the contract address"), functionName: fn, args, fees, ...(opt.value ? { value: opt.value } : {}) }));
        save();
      }
      const r = await wait(rec.pending);
      const fee = await feeOf(r.tx);
      addFee(who, fee);
      rec.tries.push({ tx: r.tx, status: r.status, exec: r.exec, leader: r.leader, votes: r.votes, applied: r.applied, fee: fee === null ? null : String(fee), msg: r.msg });
      rec.pending = null; save();
      console.log(`      [${stamp()}] ${who.toUpperCase()} ${fn}(${args.map((x) => String(x).slice(0, 22)).join(", ")})${opt.value ? " +" + Number(opt.value) / 1e18 + " GEN" : ""}  ${r.tx}  ${r.status} ${r.exec}  ${tally(r.votes)}  fee ${fee}`);
      if (r.msg === "TIMEOUT" || rec.tries.length >= 4) break;
      if (!r.applied) { console.log("      the validators did not carry that round (" + tally(r.votes) + "), so nothing was stored; sending it again"); continue; }
      const again = opt.again ? opt.again(r) : 0;
      if (again > 0) { console.log(`      not yet; waiting ${Math.round(again / 1000)} s and sending it again`); await sleep(again); continue; }
      break;
    }
    const last = rec.tries[rec.tries.length - 1];
    const expect = typeof opt.expect === "function" ? opt.expect(jsonOf(last.msg)) : opt.expect;
    rec.want = {};
    for (const k of opt.watch || []) rec.want[k] = expect && expect[k] !== undefined ? String(expect[k]) : null;
    const spent = rec.tries.reduce((n, t) => n + BigInt(t.fee || "0"), 0n);
    rec.spent = String(spent);
    rec.after = {}; rec.delta = {};
    for (const k of opt.watch || []) {
      const before = BigInt(rec.before[k]);
      const want = expect && expect[k] !== undefined ? BigInt(expect[k]) - (k === who ? spent : 0n) : null;
      const now = want === null ? await balance(acct[k].address) : await settle(acct[k].address, before, want);
      rec.after[k] = String(now); rec.delta[k] = String(now - before);
    }
    rec.done = true; save();
  }
  const last = rec.tries[rec.tries.length - 1];
  return { ...last, j: jsonOf(last.msg), tries: rec.tries, delta: rec.delta || {}, spent: BigInt(rec.spent || "0"), who: rec.who };
};
const refused = (r, words) => r.status === "FINALIZED" && r.exec === "FINISHED_WITH_ERROR" && r.msg.includes(words);
// the balance moved by the expected amount, less what the step's own transactions cost when the role sent them
const moved = (r, k, want) => r.delta[k] === String(BigInt(want) - (k === r.who ? r.spent : 0n));
const votes = (r) => r.tries.map((t) => tally(t.votes)).join(", then ");

const deploy = async (id, who, file, args = []) => {
  if (!st.steps[id]) { st.steps[id] = { id, who, fn: "deploy " + file.pathname.split("/contracts/")[1], args, value: "0", tries: [] }; st.order.push(id); }
  const rec = st.steps[id];
  if (!rec.done) {
    const code = readFileSync(file, "utf8");
    for (;;) {
      if (!rec.pending) { const fees = await quote(who); rec.pending = await sendRaw(who, "deploy", () => client[who].deployContract({ code, args, leaderOnly: false, fees })); save(); }
      const r = await wait(rec.pending);
      const fee = await feeOf(r.tx);
      addFee(who, fee);
      rec.tries.push({ tx: r.tx, status: r.status, exec: r.exec, leader: r.leader, votes: r.votes, applied: r.applied, fee: fee === null ? null : String(fee), msg: r.msg.slice(0, 300) });
      rec.address = r.address; rec.pending = null; save();
      console.log(`      [${stamp()}] ${who.toUpperCase()} deploy  ${r.tx}  ${r.status} ${r.exec}  ${tally(r.votes)}  fee ${fee}  ${r.address}`);
      if (r.applied || r.msg === "TIMEOUT" || rec.tries.length >= 3) break;
    }
    rec.done = true; save();
  }
  return need(rec.address, "the address of the deployed contract");
};

// ---------- reads: paced, and made again on a 429 instead of failing ----------
let lastRead = 0;
const read = async (fn, args = [], at = null) => {
  for (let i = 0; i < 30; i++) {
    const gap = 3500 - (Date.now() - lastRead);
    if (gap > 0) await sleep(gap);
    lastRead = Date.now();
    try { return JSON.parse(String(await rd.readContract({ address: at || st.contract, functionName: fn, args }))); } catch (e) {
      if (i === 29) return { error: "VIEW ERROR " + fn + ": " + errText(e).slice(0, 100) };
      await sleep(/rate|429|limit/i.test(errText(e)) ? 25000 : 10000);
    }
  }
};
// a view read once for a check is kept with the run, so a continued run checks what was seen then
const seen = async (id, fn, args = [], at = null) => { if (!st.views[id]) { st.views[id] = { fn, args, when: stamp(), out: await read(fn, args, at) }; save(); } return st.views[id].out; };
// the chain's own clock: the stats view reports the message clock as `now`, and this machine's clock stands in
// only when a read carries none
const chainNow = async () => { const s = await read("stats", []); return Number(s.now > 0 ? s.now : Math.floor(Date.now() / 1000)); };
// an instant fixed once, the first time a step needs it, so a continued run sends the same arguments
const fixed = async (id, ahead) => { if (!st.when[id]) { st.when[id] = (await chainNow()) + ahead; save(); } return st.when[id]; };
// wait, by the chain's own clock, until an instant has passed
const untilPast = async (instant, what) => {
  for (let i = 0; i < 40; i++) {
    const left = Number(instant) - (await chainNow());
    if (left < -10) return;
    console.log(`      [${stamp()}] waiting ${left + 20} s, by the chain clock, for ${what}`);
    await sleep((left + 20) * 1000);
  }
};
const notYet = (r) => { const m = /(?:open|due) for another (\d+) seconds/.exec(r.msg); return r.exec === "FINISHED_WITH_ERROR" && m ? (Number(m[1]) + 15) * 1000 : 0; };


// ---------- the demonstration ----------
const COMMIT = process.env.COMMIT || "2b242db297b2889cef40b71a744731ffad891070";
const PAGES = `https://raw.githubusercontent.com/hossein6191/bracket/${COMMIT}/deliveries/`;
const tiersJson = (rows) => JSON.stringify(rows.map(([text, gen]) => ({ text, price: String(BigInt(Math.round(gen * 10)) * GEN / 10n) })));
const TITLE = "English to Persian translation";
const T1 = "General text of up to 600 words, such as a letter, an email or a short web page, translated from English into Persian.";
const T2 = "General text of 500 to 2000 words, such as an article or a brochure, translated from English into Persian.";
const T3 = "Certified translation of an official document of up to 3 pages, such as a birth certificate or a diploma, with the translator's signed statement.";
const CARD = tiersJson([[T1, 2], [T2, 5], [T3, 8]]);
const TOP = 8n * GEN, BOND_C1 = 2n * GEN, SLICE = BOND_C1 / 4n, PRICE1 = 2n * GEN, STAKE1 = PRICE1 / 10n, FEATURE = GEN;
const LADDER_TITLE = "Editing of English text, light to heavy";
const L1 = "Proofreading of an English text of up to 3000 words: spelling, punctuation and typing errors only.";
const L2 = "Proofreading and copy-editing of an English text of up to 3000 words: spelling, punctuation, grammar, word choice and consistency.";
const L3 = "Proofreading, copy-editing and rewriting of an English text of up to 3000 words: spelling, punctuation, grammar, word choice, consistency and the restructuring of unclear paragraphs.";
const LADDER = tiersJson([[L1, 1], [L2, 3], [L3, 6]]);
const LADDER_TOP = 6n * GEN, BOND_C2 = GEN;
// the six orders that go to delivery, every one inside tier 1
const JOBS = {
  heater: { buyer: "b1", brief: "Please translate my 80-word email to my landlord about a broken heater from English into Persian.", page: "heater-email.html" },
  thanks: { buyer: "b1", brief: "Please translate a 60-word thank-you note to my neighbours from English into Persian.", page: "thank-you-note.html", reason: "The note was not translated into Persian; I only see my own English text." },
  apology: { buyer: "b1", brief: "Please translate my 70-word apology email to a customer about a late delivery from English into Persian.", page: "apology-email.html", reason: "The page has my English email and a promise, but no Persian translation at all." },
  invite: { buyer: "b2", brief: "Please translate my 50-word invitation to a birthday dinner from English into Persian.", page: "dinner-invitation.html", reason: "I expected Persian script; this page has Persian written in Latin letters." },
  absence: { buyer: "b2", brief: "Please translate my 70-word message to my son's teacher about his absence from English into Persian.", page: "absence-message.html" },
  driver: { buyer: "b2", brief: "Please translate my 40-word note to a delivery driver about where to leave a parcel from English into Persian." },
};
const BRIEF_MANUAL = "Translate a 9000-word technical user manual for a washing machine from English into Persian.";
const BRIEF_PAGE = "Please translate a 550-word product page for my online shop from English into Persian.";
const BRIEF_BOTH = "Please translate a general text of 550 words from English into Persian. It is a plain description of our family bakery and its opening hours.";
const BRIEF_GRAMMAR = "Please correct the spelling and also fix the grammar and the awkward word choice in my 1500-word English essay.";
const order = {};    // job -> order id, read off the quote receipts
const modelDown = (r) => (r.j && r.j.ok === false && /model could not be reached/.test(r.j.reason || "") ? 30000 : 0);

// every account holds more than the largest value it sends plus a fee deposit: Studio does not refuse an overdrawn
// value, it takes what the account has, so an underfunded refusal would look like money appearing
await fundOnce("m", 20); await fundOnce("b1", 30); await fundOnce("b2", 30); await fundOnce("s", 3);
if (!st.start) { st.start = {}; for (const k of Object.keys(ROLES)) st.start[k] = String(await balance(acct[k].address)); st.started = new Date().toISOString(); save(); }
st.commit = COMMIT; save();
console.log(`[${stamp()}] ${Object.keys(ROLES).map((k) => k.toUpperCase().padEnd(3) + " " + st.accounts[k] + "  " + ROLES[k]).join("\n           ")}\n           pages ${PAGES}`);

// ================================================================ A
console.log(`\n[${stamp()}] ---- A: deploy, cards, the shelf`);
st.contract = st.contract || await deploy("deploy", "m", FILE, []);
save();
st.listing = st.listing || await deploy("deployListing", "m", FFILE, [st.contract]);
save();
{
  const d = st.steps.deploy.tries.at(-1), f = st.steps.deployListing.tries.at(-1);
  ok(`M deploys contracts/bracket.py on GenVM v0.4 with quoted fees: ${d.status}, ${d.exec}`, d.status === "FINALIZED" && d.exec === "FINISHED_WITH_RETURN" && /^0x[0-9a-fA-F]{40}$/.test(st.contract), st.contract + "  " + tally(d.votes));
  ok(`M deploys contracts/fixtures/listing.py bound to the register: ${f.status}, ${f.exec}`, f.status === "FINALIZED" && f.exec === "FINISHED_WITH_RETURN" && /^0x[0-9a-fA-F]{40}$/.test(st.listing), st.listing + "  " + tally(f.votes));
  const t = await seen("terms", "terms", [], st.listing);
  ok("the shelf names the register it was bound to", low(t.register) === low(st.contract), JSON.stringify(t).slice(0, 120));
}
{
  const r = await call("depositNothing", "s", "deposit", [], { watch: ["s"], expect: { s: 0n } });
  ok("S deposits nothing: refused in the ring, nothing taken", r.j?.ok === false && /greater than zero/.test(r.j.reason) && moved(r, "s", 0n), votes(r));
  const thin = await call("publishThin", "m", "publish_card", [TITLE, CARD, "0"], { value: GEN / 2n, watch: ["m"], expect: { m: 0n } });
  ok("M publishes C1 with a 0.5 GEN bond: refused and the bond comes back in the same transaction", thin.j?.ok === false && /at least/.test(thin.j.reason) && thin.j.returned === String(GEN / 2n) && moved(thin, "m", 0n), votes(thin));
  const c1 = await call("publishC1", "m", "publish_card", [TITLE, CARD, "0"], { value: BOND_C1, watch: ["m"], expect: { m: -BOND_C1 } });
  ok("M publishes C1, three tiers that are meant not to overlap, with a 2 GEN bond", c1.j?.ok === true && c1.j.card === "C1" && c1.j.top_price === String(TOP) && moved(c1, "m", -BOND_C1), votes(c1));
  const c2 = await call("publishC2", "m", "publish_card", [LADDER_TITLE, LADDER, "1"], { value: BOND_C2, watch: ["m"], expect: { m: -BOND_C2 } });
  ok("M publishes C2, a ladder card, with a 1 GEN bond", c2.j?.ok === true && c2.j.card === "C2" && c2.j.ladder === "1" && moved(c2, "m", -BOND_C2), votes(c2));
  for (const card of ["C1", "C2"]) {
    const f = await call("feature" + card, "m", "feature", [card], { at: "listing", value: FEATURE, watch: ["m"], expect: { m: -FEATURE } });
    ok(`M stakes 1 GEN to feature ${card} on the shelf`, f.j?.ok === true && f.j.state === "featured" && moved(f, "m", -FEATURE), votes(f));
  }
  const shelf = await seen("shelfTwo", "shelf", [], st.listing);
  ok("the shelf lists both cards, newest first, read from the register under each entry", JSON.stringify(shelf) === '["C2","C1"]', JSON.stringify(shelf));
  const e = await call("ejectClean", "s", "eject", ["C1"], { at: "listing" });
  ok("S cannot eject a clean card", refused(e, "carries no flag on the register"), e.msg.slice(0, 100));
}

// ================================================================ B
console.log(`\n[${stamp()}] ---- B: six briefs that tier 1 covers, booked; refusals that ask no model`);
for (const [job, x] of Object.entries(JOBS)) {
  const q = await call("quote_" + job, x.buyer, "quote", ["C1", x.brief], { value: TOP, watch: [x.buyer], expect: (j) => ({ [x.buyer]: j?.outcome === "exact" ? -BigInt(j.price) : 0n }) });
  order[job] = q.j?.order;
  ok(`${x.buyer.toUpperCase()}: "${x.brief.slice(15, 70)}..." is booked at tier 1, 2 GEN held, 6 GEN back`, q.j?.outcome === "exact" && q.j.tier === 1 && q.j.mask === "100" && moved(q, x.buyer, -PRICE1), `${q.j?.order} ${q.j?.mask}  ${votes(q)}`);
}
st.orders = order; save();
{
  const own = await call("quoteOwn", "m", "quote", ["C1", BRIEF_MANUAL], { value: TOP, watch: ["m"], expect: { m: 0n } });
  ok("M quotes their own card: refused, the 8 GEN back", own.j?.ok === false && /may not quote their own card/.test(own.j.reason) && moved(own, "m", 0n), votes(own));
  const short = await call("quoteShort", "b1", "quote", ["C1", BRIEF_MANUAL], { value: 5n * GEN, watch: ["b1"], expect: { b1: 0n } });
  ok("B1 sends 5 GEN instead of the top price: refused, the 5 GEN back", short.j?.ok === false && /exactly its top price/.test(short.j.reason) && moved(short, "b1", 0n), votes(short));
  const twice = await call("quoteTwice", "b2", "quote", ["C1", JOBS.heater.brief], { value: TOP, watch: ["b2"], expect: { b2: 0n } });
  ok("B2 sends a brief already judged on C1: refused, the 8 GEN back", twice.j?.ok === false && /already judged on C1/.test(twice.j.reason) && moved(twice, "b2", 0n), votes(twice));
  const early = await call("acceptNoCredit", "m", "accept", [order.driver]);
  ok("M accepts before depositing any credit: refused, the stake must come from credit", refused(early, "deposit() first"), early.msg.slice(0, 110));
  for (const [who, v] of [["m", 15n * GEN / 10n], ["b1", GEN], ["b2", GEN]]) {
    const d = await call("deposit_" + who, who, "deposit", [], { value: v, watch: [who], expect: { [who]: -v } });
    ok(`${who.toUpperCase()} deposits ${Number(v) / 1e18} GEN of credit for stakes and dispute bonds`, d.j?.ok === true && d.j.added === String(v) && moved(d, who, -v), votes(d));
  }
}

// ================================================================ C
console.log(`\n[${stamp()}] ---- C: accept, deliver, release and dispute`);
{
  const sAccept = await call("acceptStranger", "s", "accept", [order.driver]);
  ok("S accepts somebody else's order: refused", refused(sAccept, "only the maker of C1 may accept"), sAccept.msg.slice(0, 100));
  // the order nobody delivers goes first, so its deadline runs while the rest is done
  for (const job of ["driver", "absence", "heater", "thanks", "apology", "invite"]) {
    const a = await call("accept_" + job, "m", "accept", [order[job]], { watch: ["m"], expect: { m: 0n } });
    ok(`M accepts ${order[job]}, staking 0.2 GEN of credit; nothing is paid yet`, a.j?.ok === true && a.j.stake === String(STAKE1) && a.j.status === "accepted" && moved(a, "m", 0n), votes(a));
    st.when["deliverBy_" + job] = a.j?.deliver_by; save();
    if (job === "driver") {
      const c = await call("cancelAccepted", "b2", "cancel", [order.driver]);
      ok("B2 cannot cancel once the maker has accepted and staked", refused(c, "this call needs an order that is booked"), c.msg.slice(0, 100));
      const e = await call("reclaimEarly", "b2", "reclaim", [order.driver]);
      ok("B2 cannot reclaim before the delivery deadline", refused(e, "is due for another"), e.msg.slice(0, 100));
      continue;
    }
    const bad = job === "absence" ? await call("deliverHttp", "m", "deliver", [order[job], "http://example.com/work.html"]) : null;
    if (bad) ok("M names a plain http page: refused", refused(bad, "starts with https://"), bad.msg.slice(0, 100));
    const sd = job === "absence" ? await call("deliverStranger", "s", "deliver", [order[job], PAGES + JOBS[job].page]) : null;
    if (sd) ok("S delivers on somebody else's order: refused", refused(sd, "only the maker of C1 may deliver"), sd.msg.slice(0, 100));
    const d = await call("deliver_" + job, "m", "deliver", [order[job], PAGES + JOBS[job].page], { watch: ["m"], expect: { m: 0n } });
    ok(`M delivers ${order[job]}: ${JOBS[job].page}, and the buyer's 15-minute review window starts`, d.j?.ok === true && d.j.status === "delivered" && d.j.url === PAGES + JOBS[job].page, votes(d));
    st.when["review_" + job] = d.j?.review_until; save();
    const x = JOBS[job];
    if (job === "absence") {
      const early = await call("settleEarly", "s", "settle", [order.absence]);
      ok("S settles inside the review window: refused, the window is still open", refused(early, "is open for another"), early.msg.slice(0, 100));
    }
    if (job === "heater") {
      const sr = await call("releaseStranger", "s", "release", [order.heater]);
      ok("S releases somebody else's delivery: refused", refused(sr, "may release it"), sr.msg.slice(0, 100));
      const md = await call("declineDelivered", "m", "decline", [order.heater]);
      ok("M cannot decline once the work is delivered", refused(md, "booked or accepted"), md.msg.slice(0, 100));
      const r = await call("release_heater", "b1", "release", [order.heater], { watch: ["m", "b1"], expect: { m: PRICE1, b1: 0n } });
      ok(`B1 releases ${order.heater}: the maker is paid the 2 GEN escrow, the stake goes back to the maker's credit`, r.j?.status === "released" && r.j.to_maker === String(PRICE1) && moved(r, "m", PRICE1), votes(r));
      const again = await call("disputeReleased", "b1", "dispute", [order.heater, "Changed my mind after releasing it."]);
      ok("B1 disputes an order already released: refused", refused(again, "this call needs an order that is delivered"), again.msg.slice(0, 100));
    }
    if (x.reason) {
      if (job === "thanks") {
        const sx = await call("disputeStranger", "s", "dispute", [order.thanks, x.reason]);
        ok("S disputes somebody else's delivery: refused before the page is read", refused(sx, "only the buyer who placed"), sx.msg.slice(0, 100));
      }
      const expectOf = (j) => {
        if (j?.verdict === "delivered") return { m: PRICE1, [x.buyer]: 0n };
        if (j?.verdict === "not_delivered") return { m: 0n, [x.buyer]: PRICE1 };
        if (j?.verdict === "unclear") return { m: PRICE1 / 2n, [x.buyer]: PRICE1 - PRICE1 / 2n };
        return { m: 0n, [x.buyer]: 0n };
      };
      const r = await call("dispute_" + job, x.buyer, "dispute", [order[job], x.reason], { watch: ["m", x.buyer], expect: expectOf, again: modelDown });
      st.verdicts = st.verdicts || {}; st.verdicts[job] = r.j?.verdict; save();
      // the invitation is the borderline page: Persian in Latin letters. Any of the three verdicts is a reading of it;
      // the check is that the verdict is one of them and that the money followed it.
      const want = { thanks: ["delivered"], apology: ["not_delivered"], invite: ["delivered", "not_delivered", "unclear"] }[job];
      const money = r.j?.verdict ? moved(r, "m", expectOf(r.j).m) && moved(r, x.buyer, expectOf(r.j)[x.buyer]) : false;
      ok(`${x.buyer.toUpperCase()} disputes ${order[job]} (${x.page}): the validators fetch the page and read it in both orders, verdict ${r.j?.verdict} (expected ${want.join(" or ")}), mask ${r.j?.delivery_mask}, page sha256 ${String(r.j?.page_fp).slice(0, 12)}...`, r.j?.ok === true && want.includes(r.j.verdict) && /^[0-9a-f]{64}$/.test(r.j.page_fp) && money, votes(r));
    }
  }
}

// ================================================================ D
console.log(`\n[${stamp()}] ---- D: the pricing outcomes, while the windows run`);
{
  const manual = await call("quoteManual", "b1", "quote", ["C1", BRIEF_MANUAL], { value: TOP, watch: ["b1"], expect: { b1: 0n } });
  ok("B1: a 9000-word manual is outside every tier: the whole 8 GEN back", manual.j?.outcome === "outside" && manual.j.mask === "000" && moved(manual, "b1", 0n), `${manual.j?.order} ${manual.j?.mask}  ${votes(manual)}`);
  const page = await call("quotePage", "b2", "quote", ["C1", BRIEF_PAGE], { value: TOP, watch: ["b2"], expect: (j) => ({ b2: j?.outcome === "exact" ? -BigInt(j.price) : j?.outcome === "ambiguous" ? BigInt(j.bond_paid) : 0n }) });
  st.pageOutcome = page.j?.outcome; save();
  ok(`B2: a 550-word product page, which the two orders may not read alike, comes to ${page.j?.outcome} (mask ${page.j?.mask})`, ["unclear", "ambiguous", "outside", "exact"].includes(page.j?.outcome), `${page.j?.order} ${votes(page)}`);
  if (page.j?.outcome === "exact") { const c = await call("cancelPage", "b2", "cancel", [page.j.order], { watch: ["b2"], expect: { b2: BigInt(page.j.price) } }); ok("B2 cancels it before the maker accepts", c.j?.status === "cancelled", votes(c)); }
  if (page.j?.outcome !== "ambiguous") {
    const both = await call("quoteBoth", "b1", "quote", ["C1", BRIEF_BOTH], { value: TOP, watch: ["b1"], expect: (j) => ({ b1: j?.outcome === "ambiguous" ? BigInt(j.bond_paid) : j?.outcome === "exact" ? -BigInt(j.price) : 0n }) });
    st.bothOutcome = both.j?.outcome; save();
    ok("B1: a general text of 550 words sits on tiers 1 and 2: ambiguous, the 8 GEN back with 0.5 GEN of the bond, C1 flagged 1:2 and frozen", both.j?.outcome === "ambiguous" && both.j.mask === "110" && both.j.bond_paid === String(SLICE) && moved(both, "b1", SLICE), `${both.j?.order} ${both.j?.mask}  ${votes(both)}`);
  } else {
    ok("the product page itself was read as an overlap, so the overlap is shown by it: 0.5 GEN of the bond paid and C1 frozen", page.j.bond_paid === String(SLICE) && moved(page, "b2", SLICE), page.j.mask);
  }
  const cold = await call("quoteFrozen", "b2", "quote", ["C1", BRIEF_GRAMMAR + " On C1."], { value: TOP, watch: ["b2"], expect: { b2: 0n } });
  ok("B2 quotes the frozen C1: refused, the 8 GEN back, no model asked", cold.j?.ok === false && /is frozen/.test(cold.j.reason) && moved(cold, "b2", 0n), votes(cold));
  const essay = await call("quoteEssay", "b1", "quote", ["C2", BRIEF_GRAMMAR], { value: LADDER_TOP, watch: ["b1"], expect: (j) => ({ b1: j?.outcome === "exact" ? -BigInt(j.price) : 0n }) });
  ok("B1 on the ladder C2: tiers 2 and 3 cover the essay, booked at tier 2, the narrowest: 3 GEN held, 3 GEN back", essay.j?.outcome === "exact" && essay.j.tier === 2 && essay.j.mask === "011" && moved(essay, "b1", -3n * GEN), `${essay.j?.order} ${essay.j?.mask}  ${votes(essay)}`);
  st.orders.essay = essay.j?.order; save();
  if (essay.j?.outcome === "exact") { const c = await call("cancelEssay", "b1", "cancel", [essay.j.order], { watch: ["b1"], expect: { b1: BigInt(essay.j.price) } }); ok("B1 cancels the essay order before the maker accepts: the 3 GEN back", c.j?.status === "cancelled" && moved(c, "b1", BigInt(essay.j.price)), votes(c)); }
}

// ================================================================ E
console.log(`\n[${stamp()}] ---- E: the flag moves the stake on the shelf`);
{
  const w = await call("withdrawFlagged", "m", "withdraw", ["C1"], { at: "listing" });
  ok("M can no longer withdraw the stake on the flagged C1", refused(w, "carries a flag on the register"), w.msg.slice(0, 100));
  const self = await call("ejectSelf", "m", "eject", ["C1"], { at: "listing" });
  ok("M cannot eject their own card", refused(self, "may not eject it"), self.msg.slice(0, 100));
  const e = await call("eject", "s", "eject", ["C1"], { at: "listing", watch: ["s"], expect: { s: FEATURE } });
  ok("S ejects C1 and is paid the 1 GEN stake", e.j?.ok === true && e.j.state === "ejected" && moved(e, "s", FEATURE), votes(e));
}

// ================================================================ F
console.log(`\n[${stamp()}] ---- F: the windows end`);
{
  await untilPast(st.when.review_absence, `the review window of ${order.absence}`);
  const r = await call("settle_absence", "s", "settle", [order.absence], { watch: ["m", "s"], expect: { m: PRICE1, s: 0n }, again: notYet });
  ok(`S settles ${order.absence} once its review window has passed with no dispute: the maker is paid 2 GEN, S nothing`, r.j?.status === "settled" && r.j.to_maker === String(PRICE1) && moved(r, "m", PRICE1) && moved(r, "s", 0n), votes(r));
  const sReclaim = await call("reclaimStranger", "s", "reclaim", [order.driver]);
  ok("S reclaims somebody else's order: refused", refused(sReclaim, "may reclaim it"), sReclaim.msg.slice(0, 100));
  await untilPast(st.when.deliverBy_driver, `the delivery deadline of ${order.driver}`);
  const late = await call("deliverLate", "m", "deliver", [order.driver, PAGES + "heater-email.html"]);
  ok(`M delivers ${order.driver} after its deadline: refused`, refused(late, "was due by"), late.msg.slice(0, 100));
  const rc = await call("reclaim_driver", "b2", "reclaim", [order.driver], { watch: ["b2"], expect: { b2: PRICE1 }, again: notYet });
  ok(`B2 reclaims ${order.driver}, never delivered: the 2 GEN escrow back, and the maker's 0.2 GEN stake to B2's credit`, r && rc.j?.status === "reclaimed" && rc.j.to_buyer === String(PRICE1) && moved(rc, "b2", PRICE1), votes(rc));
}

// ================================================================ G
console.log(`\n[${stamp()}] ---- G: close everything`);
{
  const before = await seen("shelfBeforeClose", "shelf", [], st.listing);
  ok("the shelf lists C2 alone: C1 was ejected", JSON.stringify(before) === '["C2"]', JSON.stringify(before));
  const c2 = await call("closeC2", "m", "close_card", ["C2"], { watch: ["m"], expect: { m: BOND_C2 } });
  ok("M closes C2 and the 1 GEN bond comes back", c2.j?.ok === true && c2.j.returned === String(BOND_C2) && moved(c2, "m", BOND_C2), votes(c2));
  const after = await seen("shelfAfterClose", "shelf", [], st.listing);
  ok("the shelf drops C2 the moment the register closes it, before its stake is withdrawn (the version 1 shelf kept it)", JSON.stringify(after) === "[]", JSON.stringify(after));
  const w = await call("withdrawC2", "m", "withdraw", ["C2"], { at: "listing", watch: ["m"], expect: { m: FEATURE } });
  ok("M withdraws the 1 GEN stake on the closed, unflagged C2", w.j?.ok === true && w.j.state === "withdrawn" && moved(w, "m", FEATURE), votes(w));
  const c1 = await call("closeC1", "m", "close_card", ["C1"], { watch: ["m"], expect: { m: BOND_C1 - SLICE } });
  ok("M closes the frozen C1 and the 1.5 GEN left of its bond comes back", c1.j?.ok === true && c1.j.returned === String(BOND_C1 - SLICE) && moved(c1, "m", BOND_C1 - SLICE), votes(c1));
  for (const who of ["m", "b1", "b2"]) {
    const cr = await read("credit_of", [st.accounts[who]]);
    st.credits = st.credits || {}; st.credits[who] = st.credits[who] || cr.credit; save();
    const amount = BigInt(st.credits[who]);
    const w2 = await call("withdrawCredit_" + who, who, "withdraw", [], { watch: [who], expect: { [who]: amount } });
    ok(`${who.toUpperCase()} withdraws its ${Number(amount) / 1e18} GEN of credit`, w2.j?.ok === true && w2.j.paid === String(amount) && moved(w2, who, amount), votes(w2));
  }
  const none = await call("withdrawNone", "s", "withdraw", []);
  ok("S withdraws credit it never had: refused", refused(none, "holds no credit"), none.msg.slice(0, 80));
}

// ================================================================ H
console.log(`\n[${stamp()}] ---- H: views, code and money`);
{
  const stats = await seen("statsEnd", "stats", []);
  const v = st.verdicts || {};
  ok("stats(): every order ended, nothing held, and one of each delivery ending", stats.live === 0 && stats.held === "0" && stats.released === 1 && stats.settled === 1 && stats.reclaimed === 1 && stats.judged === 3 && stats.held_stakes === "0" && stats.credit_total === "0", JSON.stringify(stats).slice(0, 400));
  const rows = {};
  for (const [job, id] of Object.entries(order)) rows[job] = await seen("order_" + job, "order", [id]);
  ok("order rows: released, judged three times, settled by S, reclaimed with the stake to B2", rows.heater.status === "released" && rows.thanks.verdict === v.thanks && rows.apology.verdict === v.apology && rows.invite.verdict === v.invite && rows.absence.status === "settled" && low(rows.absence.settled_by) === low(st.accounts.s) && rows.driver.status === "reclaimed" && low(rows.driver.stake_to) === low(st.accounts.b2), Object.values(rows).map((r) => r.order + " " + r.status + " " + r.verdict + " " + r.delivery_mask).join(", "));
  const refs = await seen("refusals", "refusals", []);
  ok("refusals(): the payable refusals are kept in the ring, each with its sender", Array.isArray(refs) && refs.length >= 5, refs.map?.((r) => r.reason.slice(0, 30)).join(" | "));
  const rule = await seen("rule", "rule", []);
  ok("rule(): the delivery rule in words, with both windows", rule.caps?.review_window === 900 && rule.caps?.deliver_window === 1800 && String(rule.delivery?.dispute).includes("exact equality"), Object.keys(rule.delivery || {}).join(","));
  ok("the register's own balance is zero", (await balance(st.contract)) === 0n, String(await balance(st.contract)));
  ok("the shelf's own balance is zero", (await balance(st.listing)) === 0n, String(await balance(st.listing)));
  st.code = {};
  for (const [name, addr, file] of [["bracket", st.contract, FILE], ["listing", st.listing, FFILE]]) {
    const bytes = readFileSync(file);
    const chain = Buffer.from(String(await rpc("gen_getContractCode", [addr])), "base64");
    st.code[name] = { address: addr, bytes: chain.length, sha256: sha(chain), file_bytes: bytes.length, file_sha256: sha(bytes), identical: Buffer.compare(chain, bytes) === 0 };
    save();
    ok(`the code deployed at ${addr} is byte for byte ${file.pathname.split("/").slice(-2).join("/")}`, st.code[name].identical, `${chain.length} bytes, sha256 ${st.code[name].sha256}`);
  }
  st.end = {}; for (const k of Object.keys(ROLES)) st.end[k] = String(await balance(acct[k].address));
  st.ended = new Date().toISOString(); save();
  // what each account should have gained or lost: the sum of every step's expected change
  const want = Object.fromEntries(Object.keys(ROLES).map((k) => [k, 0n]));
  let unwatched = [];
  for (const id of st.order) { const s = st.steps[id]; for (const k of Object.keys(s.want || {})) { if (s.want[k] === null) unwatched.push(id + ":" + k); else want[k] += BigInt(s.want[k]); } }
  const net = (k) => BigInt(st.end[k]) - BigInt(st.start[k]);
  const feeTotal = (k) => BigInt(st.fees[k] || "0");
  ok("over the run every account ends exactly where the money table says, less exactly the fees its own transactions paid", unwatched.length === 0 && Object.keys(want).every((k) => net(k) === want[k] - feeTotal(k)), Object.keys(want).map((k) => k.toUpperCase() + " " + Number(net(k)) / 1e18 + " (table " + Number(want[k]) / 1e18 + ", fees " + Number(feeTotal(k)) / 1e18 + ")").join("  "));
  const all = st.order.flatMap((id) => st.steps[id].tries);
  const badTx = all.filter((t) => t.status !== "FINALIZED" || !["FINISHED_WITH_RETURN", "FINISHED_WITH_ERROR"].includes(t.exec));
  ok(`every one of the ${all.length} transactions is FINALIZED with an execution result of FINISHED_WITH_RETURN or FINISHED_WITH_ERROR, and every one paid a fee`, badTx.length === 0 && all.every((t) => t.fee !== null && BigInt(t.fee) > 0n), badTx.map((t) => t.tx + " " + t.status + " " + t.exec).join(", "));
  st.fee_summary = Object.fromEntries(Object.keys(ROLES).map((k) => [k, String(feeTotal(k))]));
  save();
}

// ================================================================ I
// One more delivery, on a card of its own: a certified translation whose signed statement is only an image, so
// that whether the page delivers what the tier promises cannot be decided from its text. Its page was committed
// after the others, so it is read at COMMIT2.
console.log(`\n[${stamp()}] ---- I: a delivery the page text cannot decide`);
{
  const COMMIT2 = process.env.COMMIT2 || "658c32146bdc769ad05a0d10ea7d45156f12b63e";
  const PAGE2 = `https://raw.githubusercontent.com/hossein6191/bracket/${COMMIT2}/deliveries/certified-diploma.html`;
  const T2_FIXED = "General text of 601 to 2000 words, such as an article or a brochure, translated from English into Persian.";
  const CARD3 = tiersJson([[T1, 2], [T2_FIXED, 5], [T3, 8]]);
  const DIPLOMA = "I need a certified translation of my two-page university diploma into Persian, with your signed statement.";
  const PRICE3 = 8n * GEN, STAKE3 = PRICE3 / 10n;
  st.commit2 = COMMIT2; save();
  const again = await call("publishSpent", "m", "publish_card", [TITLE, CARD, "0"], { value: GEN, watch: ["m"], expect: { m: 0n } });
  ok("M publishes C1's flagged tiers again: refused, the bond back", again.j?.ok === false && /found to overlap on C1/.test(again.j.reason) && moved(again, "m", 0n), votes(again));
  const c3 = await call("publishC3", "m", "publish_card", [TITLE, CARD3, "0"], { value: GEN, watch: ["m"], expect: { m: -GEN } });
  ok("M publishes C3, C1 with tier 2 made to start at 601 words, with a 1 GEN bond", c3.j?.ok === true && c3.j.card === "C3" && moved(c3, "m", -GEN), votes(c3));
  for (const who of ["m", "b1"]) {
    const d = await call("deposit2_" + who, who, "deposit", [], { value: GEN, watch: [who], expect: { [who]: -GEN } });
    ok(`${who.toUpperCase()} deposits 1 GEN of credit`, d.j?.ok === true && moved(d, who, -GEN), votes(d));
  }
  const q = await call("quoteDiploma", "b1", "quote", ["C3", DIPLOMA], { value: PRICE3, watch: ["b1"], expect: (j) => ({ b1: j?.outcome === "exact" ? -BigInt(j.price) : 0n }) });
  const o = q.j?.order; st.orders.diploma = o; save();
  ok("B1: a certified translation of a two-page diploma is booked at tier 3, the whole 8 GEN held", q.j?.outcome === "exact" && q.j.tier === 3 && q.j.mask === "001" && moved(q, "b1", -PRICE3), `${o} ${q.j?.mask}  ${votes(q)}`);
  const a = await call("accept_diploma", "m", "accept", [o], { watch: ["m"], expect: { m: 0n } });
  ok(`M accepts ${o}, staking 0.8 GEN of credit`, a.j?.ok === true && a.j.stake === String(STAKE3), votes(a));
  const d = await call("deliver_diploma", "m", "deliver", [o, PAGE2], { watch: ["m"], expect: { m: 0n } });
  ok(`M delivers ${o}: certified-diploma.html, the translation in text and the signed statement only as an image`, d.j?.status === "delivered", votes(d));
  const reason = "The signed statement is not on the page as text, so I cannot check that it is there.";
  const expectOf = (j) => j?.verdict === "delivered" ? { m: PRICE3, b1: 0n } : j?.verdict === "not_delivered" ? { m: 0n, b1: PRICE3 } : j?.verdict === "unclear" ? { m: PRICE3 / 2n, b1: PRICE3 / 2n } : { m: 0n, b1: 0n };
  const r = await call("dispute_diploma", "b1", "dispute", [o, reason], { watch: ["m", "b1"], expect: expectOf, again: modelDown });
  st.verdicts.diploma = r.j?.verdict; save();
  const money = r.j?.verdict ? moved(r, "m", expectOf(r.j).m) && moved(r, "b1", expectOf(r.j).b1) : false;
  ok(`B1 disputes ${o}: verdict ${r.j?.verdict}, mask ${r.j?.delivery_mask}, page sha256 ${String(r.j?.page_fp).slice(0, 12)}..., and the money followed the verdict`, ["delivered", "not_delivered", "unclear"].includes(r.j?.verdict) && money, votes(r));
  const vs = Object.values(st.verdicts || {});
  ok(`over the run the disputes came to every one of the three verdicts: ${JSON.stringify(st.verdicts)}`, ["delivered", "not_delivered", "unclear"].every((v) => vs.includes(v)));

  for (const who of ["m", "b1"]) {
    const cr = await read("credit_of", [st.accounts[who]]);
    st.credits2 = st.credits2 || {}; st.credits2[who] = st.credits2[who] || cr.credit; save();
    const amount = BigInt(st.credits2[who]);
    const w = await call("withdrawCredit2_" + who, who, "withdraw", [], { watch: [who], expect: { [who]: amount } });
    ok(`${who.toUpperCase()} withdraws its ${Number(amount) / 1e18} GEN of credit`, w.j?.ok === true && moved(w, who, amount), votes(w));
  }
  const close = await call("closeC3", "m", "close_card", ["C3"], { watch: ["m"], expect: (j) => ({ m: j?.ok ? GEN : 0n }) });
  ok("M closes C3 and the 1 GEN bond comes back", close.j?.ok === true && moved(close, "m", GEN), votes(close));
  // a dispute that no round carried leaves the order delivered; once its window has passed anybody settles it
  const o10 = await seen("orderDiplomaAfter", "order", [o]);
  if (o10.status === "delivered") {
    const se = await call("settle_diploma", "s", "settle", [o], { watch: ["m", "s"], expect: { m: PRICE3, s: 0n }, again: notYet });
    ok(`the dispute on ${o} was never carried, so S settles it once its window has passed: the maker is paid 8 GEN`, se.j?.status === "settled" && moved(se, "m", PRICE3) && moved(se, "s", 0n), votes(se));
    const cr = await read("credit_of", [st.accounts.m]);
    st.credits3 = st.credits3 || { m: cr.credit }; save();
    const w = await call("withdrawCredit3_m", "m", "withdraw", [], { watch: ["m"], expect: { m: BigInt(st.credits3.m) } });
    ok(`M withdraws the ${Number(BigInt(st.credits3.m)) / 1e18} GEN stake that came back to its credit`, w.j?.ok === true && moved(w, "m", BigInt(st.credits3.m)), votes(w));
    const c = await call("closeC3b", "m", "close_card", ["C3"], { watch: ["m"], expect: { m: GEN } });
    ok("M closes C3 now that nothing on it holds escrow, and the 1 GEN bond comes back", c.j?.ok === true && moved(c, "m", GEN), votes(c));
  }
  // the second way a quote comes to unclear, and the one a run can show on purpose: a card declared a ladder whose
  // middle tier is not in fact broader than the first, so the covering tiers are not an unbroken run
  const BROKEN = tiersJson([["Translation from English into Persian of a text of up to 300 words, on any subject.", 1], ["Translation from English into Persian of a technical text of up to 1000 words, such as a manual.", 2], ["Translation from English into Persian of a text of up to 2000 words, on any subject.", 3]]);
  const POEM = "Please translate my 200-word poem about the sea from English into Persian.";
  const c4 = await call("publishC4", "m", "publish_card", ["English to Persian translation, by length", BROKEN, "1"], { value: GEN, watch: ["m"], expect: { m: -GEN } });
  ok("M publishes C4, declared a ladder, whose middle tier covers technical text only", c4.j?.ok === true && c4.j.card === "C4" && moved(c4, "m", -GEN), votes(c4));
  const poem = await call("quotePoem", "b2", "quote", ["C4", POEM], { value: 3n * GEN, watch: ["b2"], expect: (j) => ({ b2: j?.outcome === "exact" ? -BigInt(j.price) : 0n }) });
  ok(`B2: a 200-word poem on C4 reads ${poem.j?.mask}: tiers 1 and 3 cover it and tier 2 does not, not the unbroken run a ladder promises, so it is unclear, the 3 GEN back and no bond moved`, poem.j?.outcome === "unclear" && poem.j.mask === "101" && poem.j.bond_paid === "0" && moved(poem, "b2", 0n), `${poem.j?.order} ${votes(poem)}`);
  if (poem.j?.outcome === "exact") { const c = await call("cancelPoem", "b2", "cancel", [poem.j.order], { watch: ["b2"], expect: { b2: BigInt(poem.j.price) } }); ok("B2 cancels it", c.j?.status === "cancelled", votes(c)); }
  const close4 = await call("closeC4", "m", "close_card", ["C4"], { watch: ["m"], expect: { m: GEN } });
  ok("M closes C4 and the 1 GEN bond comes back", close4.j?.ok === true && moved(close4, "m", GEN), votes(close4));
  const stats = await seen("statsVeryEnd", "stats", []);
  const outcomes = st.order.map((id) => st.steps[id]).filter((x) => x.fn === "quote").map((x) => jsonOf(x.tries.at(-1)?.msg || "")?.outcome).filter(Boolean);
  ok(`over the run the quotes came to every pricing outcome: ${[...new Set(outcomes)].join(", ")}`, ["exact", "outside", "ambiguous", "unclear"].every((v) => outcomes.includes(v)));
  ok("stats() at the very end: nothing held, every order ended", stats.live === 0 && stats.held === "0" && stats.open_cards === 0, JSON.stringify(stats).slice(0, 300));
  ok("the register's own balance is zero at the very end", (await balance(st.contract)) === 0n, String(await balance(st.contract)));
  st.end = {}; for (const k of Object.keys(ROLES)) st.end[k] = String(await balance(acct[k].address));
  st.ended = new Date().toISOString(); save();
  const want = Object.fromEntries(Object.keys(ROLES).map((k) => [k, 0n]));
  let unwatched = [];
  for (const id of st.order) { const s = st.steps[id]; for (const k of Object.keys(s.want || {})) { if (s.want[k] === null) unwatched.push(id + ":" + k); else want[k] += BigInt(s.want[k]); } }
  const net = (k) => BigInt(st.end[k]) - BigInt(st.start[k]);
  const feeTotal = (k) => BigInt(st.fees[k] || "0");
  ok("over the whole run, phase I included, every account ends exactly where the money table says, less exactly the fees its own transactions paid", unwatched.length === 0 && Object.keys(want).every((k) => net(k) === want[k] - feeTotal(k)), Object.keys(want).map((k) => k.toUpperCase() + " " + Number(net(k)) / 1e18 + " (table " + Number(want[k]) / 1e18 + ", fees " + Number(feeTotal(k)) / 1e18 + ")").join("  "));
  const all = st.order.flatMap((id) => st.steps[id].tries);
  ok(`every one of the ${all.length} transactions is FINALIZED with an execution result, and every one paid a fee`, all.every((t) => t.status === "FINALIZED" && ["FINISHED_WITH_RETURN", "FINISHED_WITH_ERROR"].includes(t.exec) && t.fee !== null && BigInt(t.fee) > 0n));
  st.fee_summary = Object.fromEntries(Object.keys(ROLES).map((k) => [k, String(feeTotal(k))]));
  save();
}

st.checks = { pass, fail }; save();
console.log(`\n${pass} passed, ${fail} failed`);
console.log("Bracket:", st.contract, " Listing:", st.listing);
console.log("transactions:", st.order.reduce((n, id) => n + st.steps[id].tries.length, 0), "in", st.order.length, "steps; sent a second time:", st.order.filter((id) => st.steps[id].tries.length > 1).join(", ") || "none");
console.log("fees paid, atto:", JSON.stringify(st.fee_summary));
console.log("record:", RECORD);
process.exit(fail ? 1 : 0);
