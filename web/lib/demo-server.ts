// The demo maker, server side only (imported by app/api/demo/*). It holds a throwaway Studio test key from
// the DEMO_MAKER_KEY environment variable and signs exactly five kinds of call with it, each one only when
// the chain says it is the maker's turn (lib/demo-maker.ts):
//
//   publish_card()  the two demo cards, when the register has no open, unfrozen copy of one;
//   deposit()       credit for its stakes, when its credit falls below a floor;
//   accept()        a visitor's booked order on its translation card, on request;
//   deliver()       one of its commit-pinned delivery pages on an accepted order, on request.
//
// Nothing a visitor types is ever signed: the routes take an order id and a page id. The key is never
// logged, never returned and never written anywhere; an answer names the bot's public address at most.
// Its balance is topped up from Studio's faucet, far above anything it sends.

import { createAccount, createClient } from "genlayer-js";
import { getAddress, type Address } from "viem";

import { balanceOf, contractAddress, isMock, readCards, readChainClock, readCredit, readOrder, studio, stakeOf } from "./chain";
import { cleanKey, keyProblem } from "./demo-key";
import { DEMO_LIMITS, createLimiter } from "./demo-limit";
import {
  ACCEPTS_PER_DAY,
  BALANCE_FLOOR,
  CREDIT_FLOOR,
  CREDIT_TOPUP,
  DEMO_CARDS,
  FAUCET_GEN,
  acceptProblem,
  deliverProblem,
  demoPage,
  pickDemoCards,
  tiersJsonOf,
  type DemoStatus,
} from "./demo-maker";
import { quoteFees } from "./fees";
import { decodeTx, isDone, rpc, sleep, type RawTx } from "./rpc";

type Account = ReturnType<typeof createAccount>;
let account: { key: string; value: Account } | null = null;

const KEY_VAR = "DEMO_MAKER_KEY";

function demoAccount(): Account | null {
  const raw = process.env[KEY_VAR];
  if (keyProblem(raw)) return null;
  const key = cleanKey(raw);
  if (!account || account.key !== key) account = { key, value: createAccount(key as `0x${string}`) };
  return account.value;
}

export const MOCK_REASON = "in the demo build there is no demo maker; switch personas to play the maker";
export const NO_CONTRACT_REASON = "the site has no contract configured";
export const RPC_DOWN = "Studio's RPC did not answer; try again in a minute";
export const NO_BALANCE = "the demo maker's account holds no GEN and Studio's faucet did not top it up";
export const SETTING_UP = "the demo maker is putting its cards up or topping up its credit; try again in a minute";

/** The bot signs from its own balance; Studio's faucet refills it well above what it sends. */
async function ensureBalance(bot: string): Promise<boolean> {
  const have = await balanceOf(bot);
  if (have >= BALANCE_FLOOR) return true;
  try {
    await rpc("sim_fundAccount", { account_address: getAddress(bot), amount: FAUCET_GEN * 1e18 });
  } catch {
    return have > 5n * 10n ** 18n;
  }
  for (let i = 0; i < 6; i++) {
    await sleep(2000);
    try {
      if ((await balanceOf(bot)) > have) return true;
    } catch {
      /* one dropped read; ask again */
    }
  }
  return have > 5n * 10n ** 18n;
}

// One signature at a time: two calls signed at once would ask for the same nonce.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

async function sign(functionName: string, args: (string | number)[], value = 0n): Promise<string> {
  const a = demoAccount()!;
  const hash = await serial(async () => {
    const client = createClient({ chain: studio, account: a });
    // Studio v0.123: every write carries the fees quoted for it (lib/fees.ts), paid from the bot's balance.
    const fees = await quoteFees(client);
    return client.writeContract({ address: contractAddress() as Address, functionName, args, value, fees });
  });
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("no hash");
  return hash;
}

/** Upkeep calls sent by this process and not yet final, so a second status read does not send them again. */
const upkeep = new Map<string, { hash: string; at: number }>();
const UPKEEP_HOLD_MS = 180_000;

async function moving(slot: string, map: Map<string, { hash: string; at: number }>, holdMs: number): Promise<boolean> {
  const last = map.get(slot);
  if (!last) return false;
  if (Date.now() - last.at > holdMs) {
    map.delete(slot);
    return false;
  }
  try {
    const tx = await rpc<RawTx | null>("eth_getTransactionByHash", [last.hash]);
    if (tx && isDone(decodeTx(tx))) {
      map.delete(slot);
      return false;
    }
  } catch {
    /* unreadable now: still moving, as far as anyone can tell */
  }
  return true;
}

/** Sends an upkeep call unless one for the same slot is still moving. True when something is on its way. */
async function keepUp(slot: string, functionName: string, args: (string | number)[], value: bigint): Promise<boolean> {
  if (await moving(slot, upkeep, UPKEEP_HOLD_MS)) return true;
  try {
    upkeep.set(slot, { hash: await sign(functionName, args, value), at: Date.now() });
    return true;
  } catch {
    return false;
  }
}

let cached: { at: number; value: DemoStatus } | null = null;
const STATUS_TTL_MS = 20_000;

/** Whether the demo maker can act now, and exactly why not. Puts its cards up and its credit back when either is missing. */
export async function demoStatusNow(opts: { fresh?: boolean } = {}): Promise<DemoStatus> {
  const register = contractAddress();
  const off = (reason: string, bot = "", extra: Partial<DemoStatus> = {}): DemoStatus => ({
    online: false,
    reason,
    bot,
    register,
    cards: { translation: "", editing: "" },
    creditAtto: "0",
    ...extra,
  });
  if (isMock) return off(MOCK_REASON);
  const problem = keyProblem(process.env[KEY_VAR]);
  if (problem) return off(problem);
  const bot = demoAccount()!.address.toLowerCase();
  if (!register) return off(NO_CONTRACT_REASON, bot);
  if (!opts.fresh && cached && Date.now() - cached.at < STATUS_TTL_MS && cached.value.register === register) return cached.value;
  let value: DemoStatus;
  try {
    if (!(await ensureBalance(bot))) return off(NO_BALANCE, bot);
    const [list, credit] = await Promise.all([readCards(undefined, { fresh: true }), readCredit(bot, { fresh: true })]);
    const cards = pickDemoCards(list.data.rows, bot);
    const extra = { cards, creditAtto: credit.data };
    let settingUp = false;
    for (const spec of DEMO_CARDS) {
      if (cards[spec.key]) continue;
      settingUp = true;
      await keepUp("publish:" + spec.key, "publish_card", [spec.title, tiersJsonOf(spec), spec.ladder ? "1" : "0"], spec.bondAtto);
    }
    if (BigInt(credit.data) < CREDIT_FLOOR) {
      // A stake for the dearest tier is all an accept needs: below the floor the maker is still online while it has that.
      await keepUp("deposit", "deposit", [], CREDIT_TOPUP);
      const dearest = DEMO_CARDS[0].tiers.reduce((top, t) => (t.priceAtto > top ? t.priceAtto : top), 0n);
      if (BigInt(credit.data) < stakeOf(dearest)) settingUp = true;
    }
    value = settingUp ? off(SETTING_UP, bot, extra) : { online: true, reason: "", bot, register, ...extra };
  } catch {
    return off(RPC_DOWN, bot);
  }
  cached = { at: Date.now(), value };
  return value;
}

const limiter = createLimiter(DEMO_LIMITS);
const acceptsBy = new Map<string, number[]>();
/** Calls on an order sent by this process and not yet final. */
const inflight = new Map<string, { hash: string; at: number }>();

export type ServerAnswer = { status: number; body: { ok: true; hash: string } | { ok: false; reason: string; retryAfter?: number } };

const no = (status: number, reason: string, retryAfter?: number): ServerAnswer => ({
  status,
  body: retryAfter ? { ok: false, reason, retryAfter } : { ok: false, reason },
});

async function ready(order: string): Promise<DemoStatus | ServerAnswer> {
  const s = await demoStatusNow();
  if (!s.online) return no(503, "the demo maker is offline: " + s.reason);
  const turn = limiter.attempt(order, Date.now());
  if (!turn.ok) return no(429, `the demo maker was asked about ${order} a moment ago; try again in ${turn.retryAfter} s`, turn.retryAfter);
  if (await moving(order, inflight, DEMO_LIMITS.sentHoldMs)) return no(409, `the demo maker's last call on ${order} is still going through; try again once it is final`);
  return s;
}

async function send(order: string, functionName: string, args: (string | number)[]): Promise<ServerAnswer> {
  try {
    const hash = await sign(functionName, args);
    inflight.set(order, { hash, at: Date.now() });
    cached = null;
    return { status: 200, body: { ok: true, hash } };
  } catch {
    // Nothing of the error goes out: it is the network's, and it is not the visitor's business.
    return no(502, "Studio did not take the demo maker's call; try again in a minute");
  }
}

/** POST /api/demo/accept: the demo maker accepts a booked order on its translation card. */
export async function sendAccept(order: string, client: string): Promise<ServerAnswer> {
  const s = await ready(order);
  if ("status" in s) return s;
  let o;
  try {
    o = (await readOrder(order, { fresh: true })).data;
  } catch {
    return no(502, "could not read the order from Studio; try again in a minute");
  }
  const problem = acceptProblem(o, s.bot, s.cards);
  if (problem) return no(409, problem);
  const credit = BigInt(s.creditAtto);
  if (credit < stakeOf(o!.priceAtto)) {
    await keepUp("deposit", "deposit", [], CREDIT_TOPUP);
    return no(503, "the demo maker is topping up the credit it stakes on an accept; try again in a minute");
  }
  const day = Date.now() - 86_400_000;
  const mine = (acceptsBy.get(client) ?? []).filter((t) => t > day);
  if (mine.length >= ACCEPTS_PER_DAY) return no(429, `this connection has had ${ACCEPTS_PER_DAY} demo orders accepted today, the most it may; try again tomorrow`);
  acceptsBy.set(client, [...mine, Date.now()]);
  if (acceptsBy.size > 5000) for (const [k, v] of acceptsBy) if (!v.some((t) => t > day)) acceptsBy.delete(k);
  return send(order, "accept", [order]);
}

/** POST /api/demo/deliver: the demo maker names one of its delivery pages on an accepted order. */
export async function sendDeliver(order: string, page: string): Promise<ServerAnswer> {
  const s = await ready(order);
  if ("status" in s) return s;
  let o;
  let now: number;
  try {
    [o, now] = await Promise.all([readOrder(order, { fresh: true }).then((r) => r.data), readChainClock().then((c) => c.now)]);
  } catch {
    return no(502, "could not read the order from Studio; try again in a minute");
  }
  const problem = deliverProblem(o, s.bot, s.cards, page, now);
  if (problem) return no(409, problem);
  return send(order, "deliver", [order, demoPage(page)!.url]);
}
