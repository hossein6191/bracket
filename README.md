# Bracket

## Milestone v1 — what changed

Contract version 2 is in `contracts/bracket.py`. Pricing is unchanged; what is new is what happens after a
brief is booked.

1. **Delivery, judged against the booked tier, read from the live web.** `accept` no longer pays the maker: it
   commits them, with a stake of a tenth of the price taken from credit, and the work is due within 30 minutes
   (short on purpose, for the demonstration). `deliver` names one https page that holds the work and opens the
   buyer's 15-minute review window. The buyer may `release` (the maker is paid) or `dispute` with a short reason
   and a bond of the same tenth. A dispute is one consensus round: every validator fetches the page itself and
   asks, once with the terms first and once with the page first, whether the page delivers what the booked tier
   promises for this brief, answering `delivered`, `not_delivered` or `unclear`. The value agreed is the
   two-letter mask and the sha256 of the page text, compared by exact equality. `delivered` pays the maker the
   escrow and the buyer's bond; `not_delivered` returns the escrow to the buyer with the maker's stake; `unclear`
   splits the escrow in half and moves no bond. A window that passes with no dispute lets anybody `settle` (the
   maker is paid); a deadline that passes with nothing delivered lets the buyer `reclaim` the escrow and the
   stake. Every settlement is constant work, the dispute carries no value, and the model never sees an amount, an
   address or the page's address.
2. **The two audit findings left in version 1 are fixed in code.** The Listing shelf now lists a card only while
   the register says it is open, so a closed or revised card leaves the shelf at once. A card's digest is now a
   JSON encoding of its tiers, so a `|` inside a tier can no longer make two cards share a digest. Both have
   tests, and both were mutated back to the old behaviour and caught.
3. **GenVM v0.4 and Studio v0.123.** Both contracts pin the v0.4 runner and use its API; the on-chain run uses
   genlayer-js 2.0.0 and pays quoted fees on every deploy and write.

The version 2 register and its run are in [Evidence, contract version 2](#evidence-contract-version-2). The
version 1 register keeps its own evidence below it.

## What Bracket is

A maker (a translator, an illustrator, a tutor) publishes a rate card once: two to four numbered tiers in their
own words, a price for each, and an ambiguity bond. A stranger types a brief and pays the price of the dearest
tier. In that one transaction the contract tells them which tier covers the brief, keeps exactly that tier's price
in escrow for the maker and sends the rest straight back. When no tier covers the brief the whole payment comes
back. When the maker's own card covers the brief twice, the buyer is refunded and paid a slice of the maker's
bond, and the card is frozen until the maker publishes a revised one. The thing on trial is the maker's rate card,
never the buyer's request.

When the maker accepts a booked order, the price stays in escrow until the work is on a page: the buyer releases
it, or disputes it and the validators read the page against the tier that was booked, or a window passes.

What it does not do, said before anything else:

- It judges whether a delivery page holds what the booked tier promises for the brief, not whether the work is
  good beyond that. A translation that is in the right language and the right length is `delivered` even if a
  native speaker would phrase it better.
- It cannot tell who wrote a delivery page. The maker chooses the page, so the page can change between the
  delivery and a dispute. What the validators read is kept as its sha256 on the order; a buyer who wants the page
  pinned should ask for a commit-pinned or content-addressed address, as the demonstration uses.
- A page the validators cannot read as text (an image, a PDF, a page that answers 404) delivered nothing. A page
  with more than 12,000 characters of text is not judged at all and is `unclear`: nothing is ever cut and judged
  in part.
- It does not know that a brief is honest. A brief is judged once on a card, but a reworded brief is a different
  brief and may be asked again, and somebody looking for an overlap in a card is doing what the bond is there for.
- A flag stays on its card for ever and is counted on every card revised from it, but an address is free: a maker
  can walk away from a flagged card and start again under another address. A consumer that cares binds to the
  maker's address, which `standing(card)` returns.
- A ladder card (tiers nested from the narrowest to the broadest) never pays the bond for overlap, because overlap
  is what a ladder declares. What declaring a ladder costs is structural: its prices must rise tier by tier, and
  a brief is always booked at the narrowest covering tier, which is therefore the cheapest.
- Texts are plain printable ASCII on one line, with no `<` or `>`. A brief in another script is refused at the
  door with the payment returned. Typographic quotes, dashes and the ellipsis are made plain, and runs of
  whitespace become one space, before anything is measured, stored or judged.
- The readers are language models. Two readings in two orders and a vote of validators make a reading hard to
  bend, not impossible to get wrong. A reading that does not hold still books nothing and moves no bond.

## Why this needs GenLayer

The question in the middle of the transaction is "which of these tiers, in the maker's own words, cover the whole
of this brief, in the buyer's own words". No fixed rule answers that, and nobody with money on the outcome should.
On GenLayer the validators each put the question to their own model and must agree on the answer before any money
moves, so the answer and the settlement are one transaction: the buyer never holds an unpriced order, and the
maker never holds an unearned payment.

## How consensus is used

The value reached under consensus is one short string, the mask: one character per tier in published order, `1`
where the tier covers the whole brief and `0` where it does not, or `?`.

1. Inside one non-deterministic block the leader asks twice. The two prompts carry the same instructions and the
   same texts; what differs is the order of the tiers and the letter each one stands under, chosen so that no
   tier keeps its letter or its place. Each answer is a closed table of YES or NO per letter.
2. Code turns each answer into a mask over the tiers in published order. If the two masks are the same, that mask
   is the value. If they differ, or either answer could not be read, the value is `?`. A reader that leans on a
   letter or on a position therefore ends up as `?`, never as somebody's price.
3. Every validator runs the whole of that work again with its own model, inside `try/except`, and compares the
   stored string with its own by exact equality. There is no tolerance: `110` and `100` disagree.
4. The contract writes everything else from the agreed mask: the outcome, the money, and the sentence it
   publishes. No sentence a model wrote is ever stored.

A round in which the nodes agree that no model could be reached is not a reading: the payment is returned, nothing
is spent and the same call may be made again.

Every text that reaches a prompt is untrusted and fenced: `<` and `>` become `(` and `)` and anything that could
end a line becomes a space, inside `<<<NAME>>>` and `<<<END NAME>>>` lines whose names are the contract's own
(`CARD TITLE`, `TIER A` to `TIER D`, `BRIEF`). Nothing a caller typed is ever printed on a delimiter line. No price
is ever printed in a prompt.

## The four outcomes

| mask, on a card that is not a ladder | mask, on a ladder card | outcome | the money |
|---|---|---|---|
| exactly one `1` | an unbroken run of `1` reaching the last tier | `exact`, at that tier or at the narrowest of the run | the tier's price is held for the maker; the rest is sent back in the same transaction; the order is booked |
| no `1` | no `1` | `outside` | the whole payment is sent back |
| two or more `1` | never | `ambiguous` | the whole payment is sent back with one slice of the bond (a quarter of the bond the card was published with; a revised card keeps the slice of the card it replaced); the first two covering tiers are written on the card as a flag such as `1:2`; the card is frozen |
| `?` | `?`, or any other shape | `unclear` | the whole payment is sent back; the brief is spent on that card |

## Who may do what

| call | who | what happens |
|---|---|---|
| `publish_card` | anyone; the sender is the maker | the value sent is the bond, at least 1 GEN |
| `quote` | anyone but the card's maker | the value sent must equal the card's top price exactly |
| `deposit` | anyone, for themselves | the value sent becomes credit, for a stake or a dispute bond |
| `withdraw` | anyone, for themselves | the whole of the sender's credit is paid out |
| `accept` | the card's maker | a booked order is taken: a tenth of its price is staked from the maker's credit and the work is due within 30 minutes |
| `decline` | the card's maker, before delivering | the escrow goes back to the buyer; a stake goes back to the maker's credit |
| `cancel` | the buyer, before the maker accepts | the escrow goes back to that buyer |
| `deliver` | the card's maker, before the deadline | names the page; the buyer's 15-minute review window starts |
| `release` | the buyer, after delivery | the escrow is paid to the maker, the stake back to the maker's credit |
| `dispute` | the buyer, inside the review window | one consensus round reads the page; the bond is a tenth of the price, from credit |
| `settle` | anyone, once the review window has passed | the escrow is paid to the maker; the caller is paid nothing |
| `reclaim` | the buyer, once the deadline has passed with nothing delivered | the escrow back, and the maker's stake to the buyer's credit |
| `revise_card` | the card's maker | a new card id carries what is left of the bond; the old card is closed, points to it and keeps its flags |
| `close_card` | the card's maker, when no order is booked on it | what is left of the bond goes back to the maker |

Nobody can be left stuck. A booked order can be cancelled by the buyer or declined by the maker. An accepted
order is delivered or declined by the maker, or reclaimed by the buyer after the deadline. A delivered order is
released or disputed by the buyer, or settled by anybody after the window. A maker can always reach
`close_card` once every order on the card has ended. A frozen card can be revised while its bond still covers a
slice, and closed once nothing is booked on it.

A payable call never raises. Value sent with a call that raises is not returned on this network, so every refusal
of `publish_card`, `quote` and `deposit` returns the value in the same transaction, answers `ok: false` with the reason, and
is kept in a ring of the 24 most recent refusals (`refusals()`). These are refused without asking a model: the
maker quoting their own card, a frozen or closed card, the wrong amount, a brief already judged on that card, a
card that does not exist, and a text that fails the door.

## A second contract that acts on the answer

`contracts/fixtures/listing.py` is a small, separate contract bound to one Bracket address at deployment. A maker
stakes 1 GEN or more to have a card featured, and the stake is accepted only from the address the register names
as the maker and only while `standing(card)` says the card is clean. While the card carries no flag its maker may
withdraw the stake. Once it carries a flag, anybody but its maker may eject it and is paid the stake. Its limits:
a maker can race the public from a second address (stated in the file), and closing or revising a featured card
ends the stake's risk, because a closed card takes no briefs and so can never be flagged; it can only be withdrawn.
In version 2 the shelf lists a card only while the register says it is open, so a closed or revised card leaves
the shelf at once, before its stake is withdrawn.

## The site

The site is in `web/`, live at <https://bracket-beta-two.vercel.app>. It reads the version 2 register and signs with a
browser wallet through genlayer-js 2.0.0, quoting the fee with `estimateTransactionFees()` before every write and
reading a transaction as done only once it is `FINALIZED` with its execution result.

An order page follows the whole delivery track: booked, accepted (a countdown to the delivery deadline), delivered (a
link to the page and a countdown to the end of the review window, with release, or a dispute with a reason and the
bond taken from credit), and the end of the order (the verdict receipt with its two readings and who got what, or the
settlement, the reclaim, the decline). Every waiting moment says what is happening, how long it takes, whether you
must act, whether you can leave, and where the money is. Countdowns run on the chain's clock (`stats().now`). A credit
box deposits and withdraws the credit that stakes and bonds come from.

**The demo maker.** So that one wallet can walk the track alone, the site runs a throwaway maker account on the
server (`DEMO_MAKER_KEY`). It keeps two cards open on the register: "English to Spanish translation" (1, 2 and 3
GEN, tiers meant not to overlap) and "Editing of English text, light to heavy" (a ladder at 0.5, 1.5 and 3 GEN),
and keeps its own credit topped up. On its translation card a buyer can ask it, from the order page, to accept, and
then to deliver one of three pages pinned to a commit of this repository: the thank-you note translated into Spanish
(a dispute should find it `delivered`), the same note with its translation "coming soon", and the note translated
into Persian instead of Spanish (both should be `not_delivered`). The card page offers the brief those pages were
written for, with a fresh reference, because a brief is judged once on a card. The demo maker signs nothing a
visitor typed: its routes take an order id and a page id. `GET /api/demo/status` says whether it is online, on
which register and with which cards.

## Running the tests

```
pip install -r requirements-dev.txt
python -m pytest tests/ -q
genvm-lint check contracts/bracket.py      # genvm-linter 0.11.1rc2
genvm-lint check contracts/fixtures/listing.py
python tools/mutate.py
```

The offline suite is 139 tests with no network. A stub stands in for the runtime and a small simulator for the
validators: the leader and each validator get their own scripted model, and the scripted models answer by what a
tier says, never by its letter. `tools/mutate.py` removes 218 defences one at a time and records the test that
failed for each in `tests/MUTATIONS.md`; it writes nothing if one survives.

`tests/on_chain/smoke.mjs` is the run against GenLayer Studio (chain 61999, Studio v0.123, GenVM v0.4) with four
generated accounts and genlayer-js 2.0.0. It deploys its own copies of both contracts, pays quoted fees on every
transaction, plays every pricing and delivery outcome and every refusal, records each transaction hash, vote
tally, fee and balance change, and reads the deployed code back to compare it with these files byte for byte.
`COMMIT` names the commit whose `deliveries/` pages the validators read.

```
npm ci
COMMIT=<sha> node tests/on_chain/smoke.mjs
```

The site's own tests run with no network: the delivery track's words per stage, viewer and clock, the demo maker's
rules and pages, the fee quote, the RPC helpers, and the served contract being the repository's byte for byte.

```
cd web && npm ci && npm run test:site && npm run typecheck && npm run lint
```

## Layout

```
contracts/bracket.py            the contract
contracts/fixtures/listing.py   a consumer that acts on standing(card)
deliveries/                     the delivery pages the version 2 run's validators read
tests/test_pure.py              the offline suite
tests/MUTATIONS.md              the mutation table
tests/on_chain/smoke.mjs        the on-chain run (version 2)
tests/on_chain/smoke-run.log    what the version 2 run printed
tests/on_chain_v2.md            what the version 2 run did, step by step
tests/on_chain.md               what the version 1 run did, step by step
tools/mutate.py                 generates the mutation table
CONTRACTS.md                    every method, argument and returned field
DECISIONS.md                    why it is built this way
web/                            the site
```

## Evidence, contract version 2

One run on GenLayer Studio (chain 61999, Studio v0.123, GenVM v0.4) on 26 and 27 November 2026, with genlayer-js 2.0.0
and quoted fees on every transaction: 86 transactions, 102 of 104 checks true. Every step, its transaction, vote
tally and result is in [`tests/on_chain_v2.md`](tests/on_chain_v2.md); what the run printed is in
[`tests/on_chain/smoke-run.log`](tests/on_chain/smoke-run.log).

- Register: [`0x0d553e4f77c9FA024d68956b2eb41051ea1d76d1`](https://explorer-studio.genlayer.com/address/0x0d553e4f77c9FA024d68956b2eb41051ea1d76d1),
  byte for byte `contracts/bracket.py`, sha256 `e3f83cbb49b9a426ca28115bdab53ea3776d4cd88662120f70c66d1515e9c85e`.
- Listing: [`0x9d0c505524734821b96D4C478436D6b978365E8a`](https://explorer-studio.genlayer.com/address/0x9d0c505524734821b96D4C478436D6b978365E8a),
  byte for byte `contracts/fixtures/listing.py`, sha256 `d4e3ddb8d6cc8219d7a6a73b3196735937cf3a8f11442e9e1800f6034b8f7127`.

| delivery outcome | order | transaction | what moved |
|---|---|---|---|
| released | O1 | [0xb2662e2e...](https://explorer-studio.genlayer.com/tx/0xb2662e2e3ddee7a932894afbaa3385163917ce7e1396a182633a952b7b870c5d) | 2 GEN escrow to the maker |
| disputed: delivered, mask `DD` | O2 | [0xdba08fc0...](https://explorer-studio.genlayer.com/tx/0xdba08fc091e791dd61303ebb2e30feff17f058a2b49a407dd3cc2ee9ba2d7809) | 2 GEN and the buyer's 0.2 GEN bond to the maker |
| disputed: not_delivered, mask `NN` | O3 | [0x61cc8cf9...](https://explorer-studio.genlayer.com/tx/0x61cc8cf9de7a795568aaf86b46cabfd94c2fbae1647406aee59f93dcc76cbdc4) | 2 GEN back to the buyer with the maker's 0.2 GEN stake |
| disputed: unclear, mask `ND` | O4 | [0xe9f444b6...](https://explorer-studio.genlayer.com/tx/0xe9f444b6ac9f1d05e79d953f98e65dcf22c25d463c7169c5235af6d9246a2766) | 1 GEN to each side, no bond moved |
| window passed, settled by a stranger | O5 | [0x533c989a...](https://explorer-studio.genlayer.com/tx/0x533c989a2dadf8f115be99cf2696d11acc94c6b71bc6d60701c58204e5533bba) | 2 GEN to the maker |
| never delivered, reclaimed | O6 | [0x36b945ff...](https://explorer-studio.genlayer.com/tx/0x36b945ff3db4db7f54ed452ee2b470e62d590e7cf1c0b8ae8c0503d3a3ca32c1) | 2 GEN back, the maker's stake to the buyer |

Every pricing outcome was reached on the same register: exact (`100`, and `011` on the ladder, booked at its
narrowest tier), outside (`000`), ambiguous (`110`, 0.5 GEN of the bond paid, C1 frozen, its shelf stake ejected)
and unclear (`101` on a card declared a ladder whose middle tier is not broader). The shelf dropped C2 the moment it
was closed on the register. Every stranger refusal was a signed transaction that moved nothing. At the end the
register and the shelf each held 0, and every account had moved by exactly the money table less its own fees.

The two false checks, said plainly: the dispute on O10 (a certified translation whose signed statement is only an
image) was never carried by the validators, so the order was settled to the maker after its window; and the first
attempt to close C3 was refused because O10 still held escrow. Both are explained in `tests/on_chain_v2.md`.
The same page that read `ND` here read `NN` in an earlier rehearsal: a page in Latin-letter Persian sits on the
edge of what "translated into Persian" means, and the readers do not always land on the same side.

## Evidence, contract version 1

The run below is of version 1 (GenVM v0.2), on its own register, which is no longer used.

One run on GenLayer Studio (chain 61999) on 4 October 2026: 40 transactions in 40 steps, none sent a second time,
59 of 59 checks true. Every step, with its transaction, vote tally and balance change, is in
[`tests/on_chain.md`](tests/on_chain.md).

- Register: [`0x8B694ddc287Dd1E3a644960A4891d55B6992d62C`](https://explorer-studio.genlayer.com/address/0x8B694ddc287Dd1E3a644960A4891d55B6992d62C),
  byte for byte `contracts/bracket.py`, sha256 `d3333b1ddb9e7aa508624d7f086bef833f5bf613aec189f26a26baeb46d6cc7c`.
- Listing fixture: [`0x6E2668c76d19CA000DF8A59acbB8b062Cc940D15`](https://explorer-studio.genlayer.com/address/0x6E2668c76d19CA000DF8A59acbB8b062Cc940D15),
  byte for byte `contracts/fixtures/listing.py`, sha256 `40e6fa4953f793d8655b3a9e7708b2b83b82c8935e1f8ca6529e00c251d7799c`.
- Four generated accounts: M, a translator who publishes the cards; B1 and B2, buyers; S, a stranger who buys
  nothing and ejects the flagged card from the fixture.

| outcome | brief, on card | mask | transaction | money, in the same transaction |
|---|---|---|---|---|
| exact | a 300-word letter, C1 | `100` | [0x3ffc44f8...](https://explorer-studio.genlayer.com/tx/0x3ffc44f84ad1390b477d2cb4710e0b621f983f412dfddcdd0462ad62a98afb6e) | 2 GEN held for tier 1, 6 GEN back |
| exact | a two-page certified diploma, C1 | `001` | [0x46d4a4cc...](https://explorer-studio.genlayer.com/tx/0x46d4a4cc5d2248f15368a140ca324570157e2f43e82c73fc67eb1d670f8afef1) | all 8 GEN held for tier 3 |
| outside | a 9000-word manual, C1 | `000` | [0x97102d0a...](https://explorer-studio.genlayer.com/tx/0x97102d0a4dc3438dcb5af1fa558d8933823e7b58abebf66320aa00ca96344541) | all 8 GEN back |
| unclear | a 550-word product page, C1 | `?` | [0xb009cf24...](https://explorer-studio.genlayer.com/tx/0xb009cf2416e58ebc1d2333b883e276961cf108981f65fe76fdb831ba5d882d4c) | all 8 GEN back, no bond moved |
| ambiguous | a general text of 550 words, C1 | `110` | [0x9cfe2321...](https://explorer-studio.genlayer.com/tx/0x9cfe23219c3a2d93ac5af29ee57fbbc12ccb37d06419d19e83a79876189d6d2f) | all 8 GEN back plus 0.5 GEN of the bond; C1 flagged `1:2` and frozen |
| exact | the same brief, on the revised C2 | `100` | [0x61222986...](https://explorer-studio.genlayer.com/tx/0x6122298671cec4c02b2c5b03d0682f77fba1ba0947f246c64b0748a38956ff4e) | 2 GEN held for tier 1, 6 GEN back |
| exact, ladder | spelling and grammar in an essay, C3 | `011` | [0x37d13232...](https://explorer-studio.genlayer.com/tx/0x37d1323275c092e201de614d99be86409405fbf14d328823ed552b1df732e1c3) | 3 GEN held for tier 2, the narrowest, 3 GEN back |

The flag then moved money in the second contract: the maker could no longer withdraw the 1 GEN stake on C1, and
the stranger ejected the card and was paid it
([0xf8a58cc6...](https://explorer-studio.genlayer.com/tx/0xf8a58cc6601986cad6df021bca50128b7ca8d69e292e5a97a618f4a5c66073cf)).
At the end every card was closed, the register and the fixture each held 0, and every account's balance had moved
by exactly what the ledger says.

Two things did not go as first written, and `tests/on_chain.md` says both: the product page was expected to be
read as an overlap and was read as unclear, so the overlap was shown with a second brief; and that brief's first
round was carried by no majority (2 agree, 3 disagree) before a new leader's round stored `110`.

## Licence

MIT. See `LICENSE`.
