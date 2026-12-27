# BotArena: The Sealed Ledger — 6 deterministic bots, 30 sealed-bid delivery orders played twice with seats swapped, step-by-step replay with seed + log hash, 15-duel round-robin league, version-vs-version diff naming every changed order, JSON duel-log export/import

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/indra260/botarena-1222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/indra260/botarena-1222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete, offline browser app in which autonomous bot
strategies compete in replayable sealed-bid duels. Watch a duel order by
order, replay a loss move by move from its seed alone, run the full
round-robin league, and compare two versions of your own bot on identical
tasks to see exactly which orders your tuning change flipped.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity
  units** and pays at most a **price ceiling of 8–28 points**.
- Each bot starts each playing with **24 capacity units**. Cost is
  **3 points per unit**.
- On every order both bots see the size, the ceiling, and their own
  remaining capacity, then submit one hidden integer bid or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**,
  and the bot has **enough capacity left**. The **lowest valid bid**
  wins; on equal bids the fixed seat priority decides (**Seat A wins
  ties**, shown in the app). The winner spends the capacity and earns
  **bid − cost**. An order with no valid bid goes to nobody.
- Every order sequence is **played twice with the seats swapped** (each
  bot starts each playing again with 24 units). The higher total wins
  the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B, and a seed; play, pause,
   and step forward/back order by order with both sealed bids, the
   winner, capacity left, running score, and the reason each order was
   won or lost. The 30-order strip is clickable.
2. **Replay** — open any finished duel from its seed and step through
   all 60 orders of both playings. The seed and the short hash of the
   duel log are shown large; the same seed and bots always reproduce
   the identical log.
3. **Leaderboard** — round-robin of all six built-in bots (each pair,
   both seat orders inside the duel), with wins, draws, losses, league
   points (3 per win, 1 per draw), average score, and every duel's hash.
4. **Version comparison** — run version X and version Y against the same
   three opponents on the same five seeds; see duels won, average-score
   delta, and the list of orders where the winner or earnings changed.
5. **Developer page** — the bot interface, the roster, and JSON export /
   import of a full duel log. Import re-runs the duel from the seed and
   refuses the log if its hash does not match.

## Built-in bots (deterministic)

- **Sprint** — bids cost+1 to win volume; starves on one-point margins.
- **Marge** — bids ceiling−1 for margin; few wins, each worth having.
- **Taktik** — adapts its price to remaining capacity and orders left.
- **Zufall-fix** — seeded pseudo-random; same seed, same bids.
- **Kalkül** — prices margin per capacity unit, sliding as orders run out.
- **Schild** — guards capacity, only contesting fat ceilings until late.

Tuned variants (Taktik v2, Sprint v2, Marge v2) ship alongside for the
version comparison.

## How to open the app

The app is static files under `game/` with no build step and no network
requests. Serve the folder with any static HTTP server and open it in
desktop Chrome, for example from this repository root:

```sh
node serve.ts --port 8099
# then open http://localhost:8099/
```

(ES modules do not load from a double-clicked `file://` page, so use a
local server.) Screenshot presets are real app states:
`?shot=arena&seed=555`, `?shot=replay&seed=555`, `?shot=league&seed=555`,
`?shot=compare&seed=555`.

## The bot interface

A bot is a JavaScript function in `game/src/engine.js`. It receives the
visible state and returns one integer bid, or `null` to pass:

```js
{
  id: "my-bot",
  name: "My Bot",
  tagline: "What it does, in five words",
  decide(state) {
    // state: { orderIndex, ordersLeft, size, ceiling, cost,
    //          capacityLeft, score, history, random }
    if (state.capacityLeft < state.size) return null; // pass
    const wanted = state.cost + 2;                    // integer bid
    return wanted <= state.ceiling ? wanted : null;
  },
}
```

The bot sees the order size, the price ceiling, its own remaining
capacity and score, how many orders remain, the revealed history of
finished orders, and its own seeded random stream (`state.random`).
It never sees the opponent's hidden bid or capacity. An illegal return
value (at or below cost, above the ceiling, beyond capacity) simply
loses the order, and the replay explains why.

## How to add a bot

1. Add an entry like the one above to `BOTS` in `game/src/engine.js`
   (or to `BOT_VERSIONS` for a tuned variant of an existing bot).
2. Reload the app: the bot appears in the arena selectors and joins the
   round-robin league automatically.
3. Use **Version compare** against three fixed opponents on five fixed
   seeds to measure a tuning change before trusting it.

## Determinism

Order sequences come from a seeded generator; each bot that wants
randomness draws from its own stream derived from the duel seed and its
name. The duel-log hash is computed over a canonical text of all 60
orders, so any changed bid, winner, or score changes the hash. The
engine (`game/src/engine.js`) is pure and runs identically in the
browser and under Node.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with
the vendored make.fun library in `vendor/`. No network, no clock, no
randomness: both runs write identical bytes.

## License

MIT — see `LICENSE`. No third-party libraries are used; the only
vendored file is make.fun's own dossier library (`vendor/makefun-game.ts`),
included as the kit requires.
