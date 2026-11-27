# Decisions

Why Bracket is built the way it is. Each entry is a choice that could have gone another way. The first part is
contract version 2 (milestone v1); the entries after it are from version 1 and still hold, except where version 2
says otherwise.

## Version 2: delivery after a booking

### The thing judged is the delivery against the tier that was booked

Version 1 ended where the job started: `accept` paid the maker at once. Version 2 holds the price until the work
is on a page, and a dispute asks one condition of that page: does it deliver what the booked tier promises, done
for this brief. The tier is read from the card the order was booked on, so a revision afterwards changes nothing
about what the order promised. The question is about the tier's own limits (a language, a length, a kind of
work), never about quality beyond them, because a closed promise is something validators can agree on and taste
is not.

### One question, three words, both orders, one round

The answer is one of `delivered`, `not_delivered` or `unclear`, each defined in the prompt. The question is asked
twice inside one block: with the title, the booked tier, the brief and the buyer's note first and the page last,
and with the page first and the rest after it in reverse. The two letters are the stored mask: two orders that
agree decide it, anything else is `unclear`. A validator compares the mask and the fingerprint of the page text
with its own, exactly. A dispute is read once: whatever it comes to, the order ends, so the same page is never put
to the network again for that order and nobody can ask until a round suits them.

### Every validator fetches the page itself, and the fingerprint is part of the agreed value

The page is fetched inside the leader closure, so every validator fetches it again rather than trusting what the
leader read. The sha256 of the visible text is compared with everything else, so a page that serves different
text to different nodes gets no agreement and stores nothing. The page's address is fetched and never printed in a
prompt, and no amount or address is either.

### Nothing is cut and judged in part

A page whose visible text is longer than 12,000 characters is not judged at all: it is marked `++` and is
`unclear`. Judging the first part of a page and calling the whole page delivered would be a finite probe. A body
over 200,000 bytes or 100,000 decoded characters is treated the same way, before it is walked. The limit is in
`rule()`, so a maker knows it before delivering.

### A page with nothing readable on it delivered nothing; a page nobody could fetch is given a second chance

A page that answers with a status other than 2xx, or whose visible text is empty (an image, a script-only page),
answers the same way on every node, and what it answers is that the work is not there: `not_delivered`. A page the
network could not fetch at all is different: that may be the network, not the maker, so the first such round is
recorded on the order, takes no bond and changes no money. But a maker could deliver an address that never
resolves and so make every dispute fail; so the second such round inside the window decides `not_delivered`. A
round in which no model could be reached is the network's failure and nobody's verdict: nothing is recorded.

### `unclear` splits the escrow in half and moves no bond

`unclear` means the network could not say either way. Giving the escrow to the buyer would make a dispute free
money whenever a page is hard to read; giving it to the maker would let a maker deliver something borderline and
be paid in full. Half to each puts the cost of the uncertainty on both sides equally. No bond moves, because
nobody was shown to be wrong: the maker's stake goes back to the maker and the buyer's bond back to the buyer. The
odd atto of an odd price goes to the buyer, whose money it was.

### Stakes and bonds are a tenth of the price, from credit

The maker stakes a tenth of the price when accepting; the buyer stakes the same tenth to dispute. Both are taken
from credit (`deposit`) rather than sent with the call, because the dispute runs a model and a call that runs a
model should carry no value: a round that is not carried stores nothing and so takes nothing. `accept` uses credit
too, for symmetry, and so that the card's ambiguity bond is never touched by delivery. The stake is what the buyer
receives on `not_delivered` and on `reclaim`: a maker who took the job and then delivered nothing, or nothing in
time, pays for the buyer's wait. A maker who declines before the deadline gets the stake back, because declining
is the honest way out.

### Who may end an order, and when

The buyer may cancel only before the maker accepts: once the maker has staked, the buyer's ways out are a dispute
after delivery or `reclaim` after the deadline. The maker may decline until delivering. `release` is the buyer's at
any time after delivery. `settle` is open to anybody once the review window has passed, because it decides
nothing: the payee and the amount are already on the order. Every one of these calls touches one order, one card
and at most two credits, with no loop.

### The windows are short on purpose

`DELIVER_WINDOW` is 1,800 seconds and `REVIEW_WINDOW` is 900 seconds, so a visitor can watch an order reach each
of its ends in one sitting. They are constants, stated in `rule()`; a deployment for real work would set days.

### The page belongs to the maker

The maker names the page, so the maker can change it after delivering. What the validators read is kept on the
order as its sha256, so what was judged is on record even if the page changes. The demonstration pages are read
from `raw.githubusercontent.com` pinned to one commit, which cannot change; the README says a buyer who cares
should ask for an address like that.

## Version 2: the two audit findings of version 1

- **The shelf kept a closed card.** `shelf()` listed every entry whose stake was still held here, so a card its
  maker closed or revised stayed "featured" until the maker withdrew. It now reads `standing(card)` for each of
  the at most 24 entries it lists and keeps only the ones the register says are open. The stake rules did not
  change: a closed card can still be withdrawn by its maker, or ejected if it carries a flag.
- **`|` inside a tier could collide card digests.** The digest joined the tiers with `|` and `||`, which a tier
  may itself contain, so a maker could make two different cards share a digest and have their own revision
  refused as unchanged. The digest is now the sha256 of one JSON list of the ladder flag and each tier's words and
  price; JSON escapes every quote and backslash, so the encoding is one to one.

## Version 2: GenVM v0.4 and Studio v0.123 fees

Studio (chain 61999) moved to v0.123 on 25 November 2026: every deploy and write must carry fees, and new
contracts run on GenVM v0.4. What changed, and nothing else:

- Both files pin the v0.4 runner (`# v0.4.0`, `py-genlayer:kzybg95x…`) and use its API: `import genlayer as gl`,
  `gl.contract.Contract`, `gl.storage.TreeMap`, plain integers instead of `u32(...)` and `u256(...)`,
  `gl.vm.run_nondet` in place of `run_nondet_unsafe`, `UserError.data` in place of `.message`, the clock read
  from `gl.message.raw["datetime"]`, and `gl.contract.get_at` for the shelf's reads of the register.
- Value leaves each contract in one place, `_send()`, through `gl.chain.Account(address).emit_transfer(amount)`.
  A static test checks that `emit_transfer` appears there and nowhere else.
- The smoke uses genlayer-js 2.0.0 and pays the fees quoted by `estimateTransactionFees()` on every deploy and
  write, with the leader and validator time-unit allocations at the policy's maximum (600). The per-write
  estimate (`estimateTransactionFeesForWrite`) fails on Studio, so it is not used. A transaction counts as done
  when its status is `FINALIZED` and its execution result is `FINISHED_WITH_RETURN`, or `FINISHED_WITH_ERROR`
  for a refusal. What a transaction cost its sender is `fee_accounting.paid_fee_value - total_refunded`, and the
  money table subtracts each account's own fees.

## Version 2: verified on chain

What the run in `tests/on_chain_v2.md` settled that the offline suite could not:

- Every validator fetched the delivery page itself with `gl.nondet.web.get` on GenVM v0.4 and agreed on the sha256
  of its text: `DD` on a real translation, `NN` on a placeholder, `ND` on Persian written in Latin letters, the last
  showing the two orders disagreeing and the contract storing that as `unclear`.
- The shelf's view reads the register under every entry through `gl.contract.get_at(...).view()`, and the Listing
  constructor reads it too: cross-contract reads work on v0.4.
- A dispute nobody carries (two rounds of 0 agree, 3 disagree, then a round in which no model could be reached)
  stores nothing and takes no bond; the window still ends, and the order was settled.
- The value of a `quote` whose round no majority carried came back to the buyer: the open question of version 1.
- Studio does not refuse a payable call whose value exceeds the sender's balance: it takes what the account holds.
  An earlier rehearsal of the run underfunded the maker and saw money appear; the smoke now funds every account
  above the largest value it sends.

---

# Version 1

## One transaction

The buyer sends the top price and the contract settles in the same call: the tier's price stays, the rest goes
back. A two-step design (ask, then pay) leaves a quote nobody has paid for and a window in which either side can
walk. Sending the top price up front means the contract can never be short of the price of whichever tier
applies, and never needs a second transaction from the buyer.

## What the validators agree on

One short string, the mask: `1` or `0` per tier in published order, or `?`. It is the smallest thing from which
the outcome, the money and the published sentence can all be computed, so that is all a model contributes. The
outcome is not asked for directly ("which tier applies?") because that question invites a best-fit answer and
hides an overlap; asking about every tier separately is what makes an overlap visible.

Validators compare the mask by exact string equality. A rule such as "the same number of covering tiers" or "the
same outcome" would let two nodes hold materially different readings and call it agreement.

## Two orders, and `?` as a value

A reader that favours the first item, or the letter A, would be consistent with itself and wrong. So the leader
asks twice with the tiers in two orders in which no tier keeps its letter or its place, and keeps the mask only
when both askings name the same tiers. Otherwise the stored value is `?`. Disagreement between the two orders is a
finding with its own value, not something to average away.

Both askings are inside the leader closure, and every validator runs both. A validator's own re-run is wrapped in
`try/except`: a node whose model misbehaves disagrees, it does not escape.

## `?` books nothing, moves no bond, and spends the brief

A reading that did not hold still is not evidence against the card, so the bond is not touched. It is not a
booking either. The brief is spent on that card so that the same words cannot be sent again and again until a
round comes out the way somebody wants. A reworded brief is a different brief; that cannot be prevented and the
README says so.

## A brief is judged once on a card

Every judged brief is recorded by the digest of its text in lowercase with single spaces, whatever the outcome
and whoever sent it. Verdicts are final: a cancelled order's brief cannot be re-quoted on the same card either.
The cost is that a buyer who cancels and changes their mind must change a word. The gain is that no outcome on
record can be re-rolled.

A round in which the nodes agreed that no model could be reached is different: nothing was read, so nothing is
spent.

## Refusals return, they do not raise

Value sent with a call that raises is not returned on this network. So `publish_card` and `quote` never raise:
every refusal sends the value back in the same transaction and answers `ok: false`. The refusals are kept in a
ring of 24, so a refused caller cannot grow the state. The calls that carry no value (`accept`, `decline`,
`cancel`, `revise_card`, `close_card`) decide nothing that must be remembered when they are refused, so they fail
with a deterministic error.

## The bond, the slice and the freeze

The bond is at least 1 GEN and one ambiguous finding pays a quarter of the bond the card was published with. The
slice is fixed for the life of the card and of every card revised from it, so after the fourth finding the bond
no longer covers a slice; a slice recomputed from what is left would shrink each time and never run out. When the
bond no longer covers a slice the card can only be closed.

An ambiguous finding freezes the card. Without the freeze the same overlap could be found by one brief after
another and drain the bond in minutes; with it, one overlap costs one slice, and the maker must change the card
before it prices anything again.

## A revision must be different, and flagged tiers are not published again

`revise_card` refuses the tiers the card already has, so a new title over the same overlap is not a way out of a
freeze. Tiers a flag was raised on are remembered against their maker and refused by both `publish_card` and
`revise_card`, so closing a flagged card and publishing the same tiers afresh is not a way out either. The
contract checks that a revision is different, never that it is better: the next brief tests that, and the bond
pays again if it is not.

An address is free, so this binds a maker's address and not a person. A consumer that cares reads `maker` and
`past_flags` from `standing(card)`.

Both checks compare a digest of the ladder flag and the tiers, joined with `|` and `||`. A tier may itself contain
`|`, so a maker who writes those separators into their own tiers can make two different cards share a digest and
have their own revision refused as unchanged. Only the maker's own card is affected; quoting, the bond and the
escrow never read this digest.

## The ladder flag is self-declared, so it has a structural cost

A maker who declares a ladder is never charged for overlap. If that cost nothing, every maker would declare one.
So on a ladder card prices must rise tier by tier and a brief is booked at the narrowest covering tier, which is
therefore always the cheapest: the maker gives up the dearer tier whenever two apply. The covering tiers must be
an unbroken run reaching the last tier, because that is what "nested" means.

A broken run (a narrower tier covers and a broader one does not) is `unclear` and moves no bond. With nested tiers
a broken run can come from the card or from the reading, and the two cannot be told apart from the mask, so no
money is taken from anybody on it.

## Plain ASCII on one line

Every text is held to printable ASCII with no `<` or `>` at the door, and fenced again where the prompt is built.
With one alphabet there is no look-alike of a delimiter to worry about and no invisible character. The price is
that a brief in another script is refused; it is refused before any model is asked and the payment comes back.

Typographic quotes, dashes and the ellipsis are made plain and runs of whitespace become one space before the
text is measured. That is done once, at the door, so the stored text is the judged text character for character,
and a page can show exactly what was read.

## No price in the prompt

The question is what a tier covers. A reader that could see the prices could be drawn into choosing the best
deal, for either side.

## The card's title is judged

Tiers are often written against their title ("up to 500 words" of what?). The buyer reads the title with the
tiers, so the readers do too, in its own fenced block and marked untrusted like everything else the maker wrote.

## `accept` pays at once (version 1 only)

In version 1 Bracket ended where the job started, and `accept` paid the maker. Version 2 replaces this: see
"Version 2: delivery after a booking" at the top.

## The maker may not quote their own card

It would only produce orders between a maker and themselves. A second address gets round it, so the counters on
a card are a record of what was judged, not a reputation.

## List views return bare lists

`cards()`, `cards_from`, `orders_of`, `orders_by`, `ledger` and `refusals` return a JSON list and nothing around
it. The total a page needs for paging is in `stats()`, and each row carries its own id.

## The Listing fixture

A verdict that only sits in a register is an opinion. The fixture is a second contract in which a card's standing
moves money: a stake is taken only for a clean card, returned only while the card carries no flag, and paid to
whoever ejects the card once it carries one. It binds to the register's address at deployment and reads the maker
from the register, because a card id alone is only the next number.

The payable path wraps the register read: a register that cannot be read is a refusal that returns the stake. The
paths that carry no value leave it unwrapped, so an unreadable minute reverts and can never look like "no flag".

## Verified on chain

What the one run on GenLayer Studio (`tests/on_chain.md`) settled that the offline suite could not:

- A refused `publish_card`, `quote` or `feature` returns the value it carried in the same transaction: eight
  stored refusals, each with the sender's balance unchanged once it was final.
- A `quote` keeps exactly one tier's price and sends the rest back in the same transaction: 6, 3, 0 and 6 GEN came
  back on four exact readings, 3 GEN on the ladder card, and the whole 8 GEN on the outside and unclear ones.
- An ambiguous reading pays the slice of the bond to the buyer in the same transaction, flags the pair `1:2`,
  freezes the card and lowers its bond by one slice; the next brief on the frozen card was refused.
- All four outcomes were reached with real models and a vote of validators: exact, outside, ambiguous and
  unclear. A reading the two orders did not agree on was stored as `?` and moved nothing.
- A round carried by no majority stored nothing: the overlap brief's first round went 2 agree, 3 disagree, and
  only the next leader's round, carried with 3 agree and 2 idle, wrote the order and moved the money.
- `revise_card` carries what is left of the bond to the new id, and an order booked before the revision is still
  accepted on the closed card. A ladder books at the narrowest covering tier and never touches the bond.
- The fixture reads `standing(card)` from the register under consensus and acts on it: a clean card is staked and
  withdrawn, a flagged one cannot be withdrawn or staked again, and a stranger who ejects it is paid the stake.
- With every card closed and every order ended, the register and the fixture each hold 0, and every account's
  balance moved by exactly what the ledger says. Studio charges no gas.
- The deployed bytes of both contracts are the repository files, read back with `gen_getContractCode`.

Not settled by the run: what Studio does with the value of a `quote` whose every round is left undetermined. The
one round that went without a majority was carried by the next leader, so that case never came up.

## What was left out

- (Version 1.) No deadline on a booked order. Version 2 adds the delivery deadline and the review window.
- No appeal of a reading. The reading is cheap to ask again in other words, and the bond moves only on a mask that
  two orders and a majority of validators agreed on.
- No fee. The contract holds bonds and escrow and nothing else; `held_bonds` plus `held_escrow` is its balance.
