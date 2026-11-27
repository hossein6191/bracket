# Contracts

This describes contract version 2 (milestone v1): GenVM v0.4, with delivery after a booking. Two contracts. `contracts/bracket.py` is the register. `contracts/fixtures/listing.py` is a consumer of it.

Every method returns a JSON string. Amounts are decimal strings of atto (1 GEN is 10^18 atto). Addresses come back
in lowercase. Card ids are `C1`, `C2`, ... and order ids are `O1`, `O2`, ..., assigned by the contract.

## Bracket: writes

### `publish_card(title, tiers_json, ladder)` payable

The value sent is the ambiguity bond, at least 1 GEN. Anyone; the sender is the maker.

- `title`: 4 to 60 characters.
- `tiers_json`: a JSON list of 2 to 4 objects `{"text": ..., "price": ...}`. Each text is 20 to 240 characters.
  Each price is a whole number of atto greater than zero, as a string of digits (a JSON integer is accepted; a
  number with a decimal point is refused). Two tiers may not say the same words.
- `ladder`: `"1"` when the tiers are nested from the narrowest to the broadest in the order given, `"0"` when
  they are meant not to overlap. On a ladder card each tier must cost more than the one before it.

Returns `{ok: true, card, maker, tiers, top_price, bond, bond_slice, ladder}`. `top_price` is the dearest tier.
`bond_slice` is the bond divided by four, rounded down.

A refusal returns the value in the same transaction and
`{ok: false, reason, returned, card: "", by, recorded: true}`. It never raises.

### `quote(card, brief)` payable

The value sent must equal the card's `top_price` exactly. Anyone but the card's maker. `brief` is 20 to 1200
characters.

A judged quote returns
`{ok: true, order, card, outcome, mask, tier, price, refunded, bond_paid, status, line}`:

| field | meaning |
|---|---|
| `outcome` | `exact`, `outside`, `ambiguous` or `unclear` |
| `mask` | one `0` or `1` per tier in published order, such as `0100`, or `?` |
| `tier` | the booked tier, counted from 1; `0` when none |
| `price` | what is held in escrow; `"0"` unless the outcome is `exact` |
| `refunded` | what was sent back of the payment in this transaction |
| `bond_paid` | the slice of the maker's bond sent to the buyer; `"0"` unless the outcome is `ambiguous` |
| `status` | `booked` for `exact`, otherwise `refunded` |
| `line` | a sentence the contract composes from its own phrases and numbers |

`ok` is `true` for all four outcomes: a quote that was judged is an order with an id, whatever it came to.

Refusals that ask no model return the value in the same transaction and
`{ok: false, reason, returned, card, by, recorded: true}`:

- the card does not exist
- the sender is the card's maker
- the card is closed (the reason names the card it was revised to, when there is one)
- the card is frozen
- the value is not exactly the top price
- the brief fails the door (length, a `<` or `>`, a character outside printable ASCII)
- the same brief was already judged on that card (compared in lowercase with single spaces)

A round in which the nodes agreed that no model could be reached is returned the same way; nothing is spent and
the call may be made again. `quote` never raises.

### After a booking: the life of an order

```
booked --accept--> accepted --deliver--> delivered --release--> released
   |                  |                      |-------settle----> settled      (anyone, after review_until)
   |--cancel (buyer)  |--decline (maker)     '-------dispute---> judged       (verdict: delivered, not_delivered, unclear)
   '--decline (maker) '--reclaim (buyer, after deliver_by) --> reclaimed
```

Every one of these calls carries no value and fails with an `[EXPECTED]` error that changes nothing when it is
refused: a call by the wrong party, on an order in another status, on an order that does not exist, outside its
window, or without a readable clock. Each returns `{ok: true, order, card, status, to_maker, to_buyer, maker,
buyer}` when it ends an order, where `to_maker` and `to_buyer` are the escrow paid to each in this transaction.

The stake on an accepted order and the bond on a dispute are each the order's price divided by 10, never less than
0.01 GEN. Both are taken from credit (`deposit`) and both go back to credit, never straight to a wallet.

### `accept(order)`

The maker of the order's card, on a booked order, with at least the stake in credit. Returns
`{ok: true, order, card, status: "accepted", stake, deliver_by, credit}`. `deliver_by` is 1,800 seconds after the
transaction's clock. Nothing is paid.

### `decline(order)`

The maker, on a booked or accepted order. The escrow goes back to the buyer; a stake goes back to the maker's
credit.

### `cancel(order)`

The buyer, on a booked order (before the maker accepts). The escrow goes back to the buyer.

### `deliver(order, url)`

The maker, on an accepted order, before `deliver_by`. `url` is `https://`, a lowercase host with a dot, then a path
of letters, digits and `- . _ ~ /` only, at most 300 characters, with no empty, `.` or `..` segment. Returns
`{ok: true, order, status: "delivered", url, review_until}`; `review_until` is 900 seconds later. The page is not
read here.

### `release(order)`

The buyer, on a delivered order, at any time. The escrow is paid to the maker and the stake goes back to the
maker's credit.

### `settle(order)`

Anybody, on a delivered order, once the clock is at or past `review_until`. The same money as `release`; the
caller is written on the order as `settled_by` and paid nothing.

### `reclaim(order)`

The buyer, on an accepted order, once the clock is at or past `deliver_by`. The escrow goes back to the buyer and
the maker's stake goes to the buyer's credit.

### `dispute(order, reason)`

The buyer, on a delivered order, before `review_until`, with at least the bond in credit. `reason` is 10 to 280
characters of plain printable ASCII with no `<` or `>`, tidied like every other text. Every refusal comes before the
page is fetched.

One consensus round. Every validator fetches the page itself with `gl.nondet.web.get`, takes the visible text
(tags removed, script and style text dropped, whitespace collapsed) and asks the question twice, with the terms
first and with the page first. The agreed value is `{m, fp}`: `m` is one letter per asking (`D`, `N`, `U`, or `?`
for an answer that could not be read), or a mark the contract writes without asking (`--` for a page that answered
without a 2xx and readable text, `++` for more than 12,000 characters of text, `!!` for a page the network could not
fetch); `fp` is the sha256 of the page text. Both are compared by exact equality.

| mask | verdict | the escrow | the maker's stake | the buyer's bond |
|---|---|---|---|---|
| `DD` | `delivered` | to the maker | back to the maker | to the maker |
| `NN`, `--`, or `!!` the second time | `not_delivered` | back to the buyer | to the buyer | back to the buyer |
| anything else, `++` included | `unclear` | half to each, the odd atto to the buyer | back to the maker | back to the buyer |

Returns `{ok: true, ..., verdict, delivery_mask, page_fp, dispute_bond, stake}` and ends the order. The first `!!`
returns `{ok: false, order, status: "delivered", delivery_mask: "!!", fetch_failures: 1, reason}`: it is recorded on
the order, no bond is taken, and the buyer may dispute again inside the window. A round in which the nodes agreed
that no model could be reached returns `{ok: false, reason}` and changes nothing.

### `deposit()` payable, `withdraw()`

`deposit` adds the value sent to the sender's credit and returns `{ok: true, credit, added}`; a deposit of nothing
is refused in the ring and returns `ok: false`. `withdraw` pays the sender the whole of its credit and returns
`{ok: true, paid, to}`; it fails with an `[EXPECTED]` error when there is none.

### `revise_card(card, title, tiers_json, ladder)`

The card's maker only, on an open card. The arguments are held to every rule of `publish_card`. The tiers must
differ from the card's present tiers (a new title alone is not a revision), and tiers a flag was raised on may not
be published again by the same maker. The bond left on the card must still cover one slice.

Returns `{ok: true, card, revised_from, maker, tiers, top_price, bond, bond_slice, ladder, past_flags}`. `card` is
the new id. It carries the old card's remaining bond and the same slice. The old card is closed, its `revised_to`
names the new card, and its flags stay on it. Orders booked on the old card stay there and can still be ended.
Fails with an `[EXPECTED]` error otherwise.

### `close_card(card)`

The card's maker only, on an open card with no order still holding escrow (booked, accepted or delivered). Returns `{ok: true, card, open: false, returned, to}`
and sends what is left of the bond to the maker. Fails with an `[EXPECTED]` error otherwise.

## Bracket: views

Every view takes an id, an address or a number. List views return a bare JSON list.

| view | returns |
|---|---|
| `card(card)` | one card row, or `{error}` |
| `cards()` | the 24 newest card rows, newest first |
| `cards_from(start)` | up to 24 card rows from card number `start` downwards (`"6"` or `"C6"`), newest first; after `cards()` the next page starts one below the lowest number shown |
| `standing(card)` | `{card, exists, open, frozen, flags, clean, maker, revised_to, past_flags}`; `clean` is true only for a card that exists, is open, is not frozen and carries no flag |
| `order(order)` | one order row, or `{error}` |
| `orders_of(card)` | order ids judged on that card, newest first, the last 50 |
| `orders_by(address)` | order ids of that buyer, newest first, the last 50 |
| `ledger(count)` | the newest order rows of every card, newest first; at most 24 whatever is asked for |
| `refusals()` | the 24 most recent refusals that asked no model: `{seq, by, card, reason, at}` |
| `credit_of(address)` | `{address, credit}`: what that address may withdraw or stake |
| `stats()` | the counters below |
| `rule()` | the agreement rule in words, with every cap |

A card row:

```
{card, maker, title, ladder, tiers: [{text, price}], top_price, bond, bond_slice, open, frozen,
 flags: ["1:2"], orders, booked, exact, outside, ambiguous, unclear, revised_to, revised_from,
 past_flags, digest, created_at}
```

`orders` counts every judged quote; `booked` counts the orders that still hold escrow (booked, accepted or
delivered); `past_flags` counts the
flags on the cards this one was revised from; `digest` is the identity of the tiers (the ladder flag and each
tier's words and price).

An order row:

```
{order, card, buyer, maker, brief, brief_digest, outcome, mask, tier, price, paid, refunded,
 bond_paid, status, line, at, settled_at,
 stake, accepted_at, deliver_by, url, delivered_at, review_until, dispute_bond, reason, verdict,
 delivery_mask, page_fp, fetch_failures, to_maker, to_buyer, stake_to, bond_to, settled_by}
```

`status` is `booked`, `accepted`, `delivered`, `released`, `settled`, `judged`, `reclaimed`, `declined`,
`cancelled` or `refunded`. `stake_to` and `bond_to` name the address each went to. `brief` is the text as it was judged.
`brief_digest` is the sha256 of that text in lowercase with single spaces. `at` and `settled_at` are seconds since
1970 on the transaction's own clock.

`stats()`:

```
{cards, orders, refusals, now, exact, outside, ambiguous, unclear, accepted, delivered, released, settled,
 judged, reclaimed, declined, cancelled, judged_delivered, judged_not_delivered, judged_unclear,
 fetch_failures, live, open_cards, frozen_cards, flags, revisions, held_bonds, held_escrow, held_stakes,
 credit_total, paid_to_makers, bond_paid_out, held}
```

`held` is `held_bonds + held_escrow + held_stakes + credit_total`, everything the contract holds. `now` is the
transaction clock of the read, in seconds.

## Listing: the consumer

Deployed with one argument, the Bracket address. Deployment fails if that address does not answer as a register.

| call | who | what happens |
|---|---|---|
| `feature(card)` payable | the maker the register names for that card | the value sent, at least 1 GEN, is staked; accepted only while `standing(card).clean` is true. A refusal returns the value and `{ok: false, reason, returned, by}`; it never raises, a register that could not be read included |
| `withdraw(card)` | the maker who staked it | the stake goes back, while the card carries no flag |
| `eject(card)` | anybody but that maker | allowed once the card carries a flag; the stake is paid to the caller |
| `entry(card)` view | | `{card, maker, stake, state, to, why}` with `state` `featured`, `withdrawn` or `ejected` |
| `shelf()` view | | the ids staked here, not yet withdrawn or ejected, and open on the register, newest first, among the 24 most recent entries. A card its maker closes or revises leaves the shelf at once; its stake can still be withdrawn (or ejected, if it carries a flag) |
| `terms()` view | | the bound register and the rule in words |
