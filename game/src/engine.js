// BotArena engine: sealed-bid delivery duels, fully deterministic.
// A bot is a plain function: it receives the visible state and returns
// one integer bid, or null to pass. Everything in this file is pure:
// the same seed and the same two bots always produce the same duel log,
// byte for byte, in the browser and under Node alike.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
// On equal valid bids the fixed seat priority decides: Seat A wins ties.
// The priority belongs to the seat, not the bot, and the two playings of
// a duel swap the seats, so neither bot keeps the tie-break all duel.
export const TIE_PRIORITY_SEAT = "A";

// ---------------------------------------------------------------- RNG --
// mulberry32: a small seeded generator with a 32-bit state. One stream
// makes the order sequence; each bot that wants randomness gets its own
// stream derived from the duel seed and its name, so a bot's choices
// never depend on how many numbers the other bot drew.
export function seededRandom(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromText(text) {
  // FNV-1a over the text, so "seed 7, bot Zufall-fix" is a stable stream.
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// ------------------------------------------------------------ hashing --
// cyrb53 over the canonical log text: short, stable across engines,
// and sensitive to any single changed bid, winner, or score.
export function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const combined = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return combined.toString(16).padStart(14, "0").slice(0, 12);
}

export function canonicalDuelLog(duel) {
  // The canonical form names every fact the replay shows, in fixed
  // order, so two logs hash alike only when they agree everywhere.
  const lines = [
    `botarena-duel v1 seed=${duel.seed} a=${duel.botA.id} b=${duel.botB.id}`,
  ];
  for (const playing of duel.playings) {
    lines.push(`playing ${playing.index} seatA=${playing.seatA} seatB=${playing.seatB}`);
    for (const row of playing.rows) {
      lines.push(
        [
          row.order, row.size, row.ceiling,
          row.bidA ?? "pass", row.bidB ?? "pass",
          row.winner ?? "none", row.reason,
          row.capacityA, row.capacityB, row.scoreA, row.scoreB,
        ].join(" "),
      );
    }
  }
  lines.push(`total a=${duel.totalA} b=${duel.totalB} winner=${duel.winner ?? "draw"}`);
  return lines.join("\n");
}

export function hashDuelLog(duel) {
  return hashText(canonicalDuelLog(duel));
}

// ------------------------------------------------------------- orders --
export function createOrderSequence(seed) {
  // Exactly 30 orders. Size 1..5 capacity units, ceiling 8..28 points.
  // A large order under a low ceiling can leave no bid above cost;
  // such an order goes to nobody, which the replay explains.
  const random = seededRandom(seedFromText(`orders:${seed}`));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i += 1) {
    const size = MIN_ORDER_SIZE + Math.floor(random() * (MAX_ORDER_SIZE - MIN_ORDER_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(random() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({ order: i + 1, size, ceiling, cost: COST_PER_UNIT * size });
  }
  return orders;
}

// ------------------------------------------------------- bid legality --
export function judgeBid(bid, order, capacityLeft) {
  // One place decides what a legal bid is, so the arena, the replay
  // reasons, and the developer page can never disagree.
  if (bid === null || bid === undefined) return { valid: false, why: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, why: "not an integer" };
  if (capacityLeft < order.size) return { valid: false, why: "not enough capacity left" };
  if (bid <= order.cost) return { valid: false, why: "not above cost" };
  if (bid > order.ceiling) return { valid: false, why: "above the price ceiling" };
  return { valid: true, why: "valid" };
}

function explainOrder(row, nameA, nameB) {
  const a = row.judgedA;
  const b = row.judgedB;
  if (a.valid && b.valid) {
    if (row.bidA === row.bidB) {
      return `Equal bids at ${row.bidA}: fixed seat priority gives the order to Seat ${TIE_PRIORITY_SEAT} (${nameA}).`;
    }
    const winnerName = row.winner === "A" ? nameA : nameB;
    const loserName = row.winner === "A" ? nameB : nameA;
    return `${winnerName} bid ${Math.min(row.bidA, row.bidB)} against ${loserName}'s ${Math.max(row.bidA, row.bidB)}: the lowest valid bid wins.`;
  }
  if (a.valid && !b.valid) {
    return `${nameA} takes it with ${row.bidA}; ${nameB} ${b.why === "passed" ? "passed" : `bid ${row.bidB}, ${b.why}`}.`;
  }
  if (!a.valid && b.valid) {
    return `${nameB} takes it with ${row.bidB}; ${nameA} ${a.why === "passed" ? "passed" : `bid ${row.bidA}, ${a.why}`}.`;
  }
  if (row.ceiling <= row.cost) {
    return `No valid bid exists: the ceiling ${row.ceiling} is not above the cost ${row.cost}, so the order goes to nobody.`;
  }
  return `No valid bid: ${nameA} ${a.why}, ${nameB} ${b.why}. The order goes to nobody.`;
}

// --------------------------------------------------------------- bots --
// The visible state a bot receives. It sees the order size, the price
// ceiling, its own remaining capacity, its own score, how many orders
// remain (including this one), and the revealed history of finished
// orders. It never sees the opponent's hidden bid or capacity.
export function visibleStateFor(bot, order, own, history, random) {
  return {
    botId: bot.id,
    orderIndex: order.order,
    ordersLeft: ORDERS_PER_DUEL - order.order + 1,
    size: order.size,
    ceiling: order.ceiling,
    cost: order.cost,
    capacityLeft: own.capacity,
    score: own.score,
    history,
    random,
  };
}

function clampBid(state, wanted) {
  // Shared helper for the reference bots: keep a wanted bid legal, or
  // pass when no legal bid exists at the wanted level.
  if (state.capacityLeft < state.size) return null;
  const lowest = state.cost + 1;
  if (lowest > state.ceiling) return null;
  return Math.max(lowest, Math.min(state.ceiling, Math.round(wanted)));
}

function scarcity(state) {
  // Capacity per remaining order: above ~1.6 a bot can afford to be
  // choosy, below ~0.7 it must take what it can still carry.
  return state.capacityLeft / Math.max(1, state.ordersLeft);
}

export const BOTS = [
  {
    id: "sprint",
    name: "Sprint",
    tagline: "Bids low to win volume",
    blurb: "Always one point above cost when it can carry the order. Wins almost everything it contests and earns almost nothing per win; its 24 units are gone long before order 30.",
    decide(state) {
      return clampBid(state, state.cost + 1);
    },
  },
  {
    id: "marge",
    name: "Marge",
    tagline: "Bids for margin",
    blurb: "Asks for the ceiling minus one and lets cheap orders walk away. Few wins, each worth a real margin, and capacity still in hand at the end.",
    decide(state) {
      if (state.ceiling - state.cost < 4) return null;
      return clampBid(state, state.ceiling - 1);
    },
  },
  {
    id: "taktik",
    name: "Taktik",
    tagline: "Adapts to capacity and orders left",
    blurb: "Prices by scarcity: rich in capacity it bids near cost to spend units before they expire; short on capacity it raises its price and saves units for fat ceilings.",
    decide(state) {
      const room = state.ceiling - state.cost;
      if (room < 1) return null;
      const s = scarcity(state);
      const share = s > 1.5 ? 0.18 : s > 1.0 ? 0.38 : s > 0.65 ? 0.58 : 0.78;
      if (s <= 0.65 && room < 6) return null;
      return clampBid(state, state.cost + Math.max(1, Math.round(room * share)));
    },
  },
  {
    id: "zufall-fix",
    name: "Zufall-fix",
    tagline: "Seeded pseudo-random",
    blurb: "Draws its bid from its own seeded stream, uniform between cost+1 and the ceiling, passing one time in six. Same seed, same bids, every run.",
    decide(state) {
      if (state.capacityLeft < state.size) return null;
      const lowest = state.cost + 1;
      if (lowest > state.ceiling) return null;
      if (state.random() < 1 / 6) return null;
      return lowest + Math.floor(state.random() * (state.ceiling - lowest + 1));
    },
  },
  {
    id: "kalkuel",
    name: "Kalkül",
    tagline: "Prices the unit, not the order",
    blurb: "Thinks in margin per capacity unit: it wants about 2.2 points per unit early, sliding to 1.0 as orders run out, and passes when the ceiling cannot pay its rate.",
    decide(state) {
      const progress = (state.orderIndex - 1) / ORDERS_PER_DUEL;
      const rate = 2.2 - 1.2 * progress;
      const wanted = state.cost + Math.ceil(rate * state.size);
      if (wanted > state.ceiling) {
        return state.ordersLeft <= 4 ? clampBid(state, state.cost + 1) : null;
      }
      return clampBid(state, wanted);
    },
  },
  {
    id: "schild",
    name: "Schild",
    tagline: "Guards capacity for late ceilings",
    blurb: "Passes on thin orders entirely and only contests ceilings at least 9 points above cost, bidding mid-range. A wall early, a spender when the ledger thins.",
    decide(state) {
      const room = state.ceiling - state.cost;
      const late = state.ordersLeft <= 8;
      if (!late && room < 9) return null;
      if (late && room < 3 && state.capacityLeft > 6) return null;
      return clampBid(state, state.cost + Math.max(2, Math.round(room * (late ? 0.3 : 0.55))));
    },
  },
];

// Versioned variants for the comparison screen: the same bot family
// with one tuned parameter changed, so a developer can see exactly
// which orders a tuning change flips.
export const BOT_VERSIONS = [
  ...BOTS.map((bot) => ({ ...bot, version: "v1", label: `${bot.name} v1` })),
  {
    id: "taktik-v2", name: "Taktik", version: "v2", label: "Taktik v2",
    tagline: "Scarcity curve shifted up",
    blurb: "Taktik with every scarcity share raised by 0.12: it asks more whenever capacity is tight.",
    decide(state) {
      const room = state.ceiling - state.cost;
      if (room < 1) return null;
      const s = scarcity(state);
      const share = s > 1.5 ? 0.3 : s > 1.0 ? 0.5 : s > 0.65 ? 0.7 : 0.88;
      if (s <= 0.65 && room < 8) return null;
      return clampBid(state, state.cost + Math.max(1, Math.round(room * share)));
    },
  },
  {
    id: "sprint-v2", name: "Sprint", version: "v2", label: "Sprint v2",
    tagline: "Skips the fattest ceilings",
    blurb: "Sprint that passes when the ceiling is 10+ above cost, saving units instead of winning them for one point.",
    decide(state) {
      if (state.ceiling - state.cost >= 10 && state.ordersLeft > 6) return null;
      return clampBid(state, state.cost + 1);
    },
  },
  {
    id: "marge-v2", name: "Marge", version: "v2", label: "Marge v2",
    tagline: "Ceiling minus three",
    blurb: "Marge bidding three under the ceiling instead of one, trading margin for a few more wins.",
    decide(state) {
      if (state.ceiling - state.cost < 4) return null;
      return clampBid(state, state.ceiling - 3);
    },
  },
];

export function botById(id) {
  return BOT_VERSIONS.find((bot) => bot.id === id) || BOTS[0];
}

// -------------------------------------------------------------- duels --
function runPlaying(orders, seatABot, seatBBot, seed, playingIndex) {
  // One playing of the sequence: each bot starts again with 24 units.
  const own = {
    A: { capacity: START_CAPACITY, score: 0 },
    B: { capacity: START_CAPACITY, score: 0 },
  };
  const streams = {
    A: seededRandom(seedFromText(`bot:${seed}:${playingIndex}:${seatABot.id}`)),
    B: seededRandom(seedFromText(`bot:${seed}:${playingIndex}:${seatBBot.id}`)),
  };
  const history = [];
  const rows = [];
  for (const order of orders) {
    const stateA = visibleStateFor(seatABot, order, own.A, history, streams.A);
    const stateB = visibleStateFor(seatBBot, order, own.B, history, streams.B);
    const bidA = seatABot.decide(stateA);
    const bidB = seatBBot.decide(stateB);
    const judgedA = judgeBid(bidA, order, own.A.capacity);
    const judgedB = judgeBid(bidB, order, own.B.capacity);
    let winner = null;
    if (judgedA.valid && judgedB.valid) {
      winner = bidA < bidB ? "A" : bidB < bidA ? "B" : TIE_PRIORITY_SEAT;
    } else if (judgedA.valid) winner = "A";
    else if (judgedB.valid) winner = "B";
    let earned = 0;
    if (winner) {
      const winningBid = winner === "A" ? bidA : bidB;
      earned = winningBid - order.cost;
      own[winner].capacity -= order.size;
      own[winner].score += earned;
    }
    const row = {
      order: order.order, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bidA: bidA ?? null, bidB: bidB ?? null, judgedA, judgedB,
      winner, earned,
      capacityA: own.A.capacity, capacityB: own.B.capacity,
      scoreA: own.A.score, scoreB: own.B.score,
      reason: "",
    };
    row.reason = explainOrder(row, seatABot.name, seatBBot.name);
    rows.push(row);
    history.push({
      order: order.order, size: order.size, ceiling: order.ceiling,
      bidA: row.bidA, bidB: row.bidB, winner,
    });
  }
  return {
    index: playingIndex, seatA: seatABot.id, seatB: seatBBot.id,
    rows, scoreA: own.A.score, scoreB: own.B.score,
    capacityA: own.A.capacity, capacityB: own.B.capacity,
  };
}

export function runDuel(botAId, botBId, seed) {
  // A duel is the same 30-order sequence played twice, seats swapped.
  // Totals are per bot across both playings; equal totals are a draw.
  const botA = botById(botAId);
  const botB = botById(botBId);
  const cleanSeed = Math.trunc(Number(seed)) || 0;
  const orders = createOrderSequence(cleanSeed);
  const first = runPlaying(orders, botA, botB, cleanSeed, 1);
  const second = runPlaying(orders, botB, botA, cleanSeed, 2);
  const totalA = first.scoreA + second.scoreB;
  const totalB = first.scoreB + second.scoreA;
  const duel = {
    seed: cleanSeed,
    botA: { id: botA.id, name: botA.name, label: botA.label || botA.name },
    botB: { id: botB.id, name: botB.name, label: botB.label || botB.name },
    orders,
    playings: [first, second],
    totalA, totalB,
    winner: totalA > totalB ? "A" : totalB > totalA ? "B" : null,
    tiePrioritySeat: TIE_PRIORITY_SEAT,
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

// ------------------------------------------------------------- league --
export function runLeague(seed) {
  // Round-robin of all built-in bots: each pair meets once as a duel,
  // which already plays both seat orders. 3 points per win, 1 per draw.
  const table = new Map(BOTS.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const duels = [];
  for (let i = 0; i < BOTS.length; i += 1) {
    for (let j = i + 1; j < BOTS.length; j += 1) {
      const duel = runDuel(BOTS[i].id, BOTS[j].id, seed);
      duels.push(duel);
      const a = table.get(BOTS[i].id);
      const b = table.get(BOTS[j].id);
      a.played += 1; b.played += 1;
      a.scoreFor += duel.totalA; a.scoreAgainst += duel.totalB;
      b.scoreFor += duel.totalB; b.scoreAgainst += duel.totalA;
      if (duel.winner === "A") { a.wins += 1; b.losses += 1; a.points += 3; }
      else if (duel.winner === "B") { b.wins += 1; a.losses += 1; b.points += 3; }
      else { a.draws += 1; b.draws += 1; a.points += 1; b.points += 1; }
    }
  }
  const rows = [...table.values()].map((row) => ({
    ...row,
    averageScore: row.played ? row.scoreFor / row.played : 0,
    difference: row.scoreFor - row.scoreAgainst,
  })).sort((x, y) => y.points - x.points || y.difference - x.difference || y.averageScore - x.averageScore || x.name.localeCompare(y.name));
  rows.forEach((row, index) => { row.rank = index + 1; });
  return { seed: Math.trunc(Number(seed)) || 0, rows, duels };
}

// ------------------------------------------------- version comparison --
export function compareVersions(versionXId, versionYId, opponentIds, seeds) {
  // X and Y each face the same opponents on the same seeds. The diff
  // lists every order whose winner or earnings changed between the
  // X-duel and the Y-duel against the same opponent on the same seed.
  const runs = [];
  const flipped = [];
  let xWins = 0; let yWins = 0; let draws = 0;
  let xScore = 0; let yScore = 0; let duelsPlayed = 0;
  for (const opponentId of opponentIds) {
    for (const seed of seeds) {
      const duelX = runDuel(versionXId, opponentId, seed);
      const duelY = runDuel(versionYId, opponentId, seed);
      duelsPlayed += 1;
      xScore += duelX.totalA;
      yScore += duelY.totalA;
      const xResult = duelX.winner === "A" ? "win" : duelX.winner === "B" ? "loss" : "draw";
      const yResult = duelY.winner === "A" ? "win" : duelY.winner === "B" ? "loss" : "draw";
      if (xResult === "win") xWins += 1;
      if (yResult === "win") yWins += 1;
      if (xResult === "draw" && yResult === "draw") draws += 1;
      runs.push({
        opponentId, opponentName: botById(opponentId).name, seed,
        xScore: duelX.totalA, xAgainst: duelX.totalB, xResult, xHash: duelX.hash,
        yScore: duelY.totalA, yAgainst: duelY.totalB, yResult, yHash: duelY.hash,
        delta: duelY.totalA - duelX.totalA,
      });
      for (let p = 0; p < 2; p += 1) {
        for (let r = 0; r < ORDERS_PER_DUEL; r += 1) {
          const before = duelX.playings[p].rows[r];
          const after = duelY.playings[p].rows[r];
          // In playing 2 the version bot sits in Seat B; normalize the
          // winner to "version bot / opponent / nobody" before diffing.
          const norm = (row, playing) => {
            if (!row.winner) return "nobody";
            const versionSeat = playing === 0 ? "A" : "B";
            return row.winner === versionSeat ? "version" : "opponent";
          };
          const beforeWinner = norm(before, p);
          const afterWinner = norm(after, p);
          const beforeEarned = beforeWinner === "version" ? before.earned : 0;
          const afterEarned = afterWinner === "version" ? after.earned : 0;
          if (beforeWinner !== afterWinner || beforeEarned !== afterEarned) {
            flipped.push({
              opponentName: botById(opponentId).name, seed,
              playing: p + 1, order: before.order,
              size: before.size, ceiling: before.ceiling,
              before: `${beforeWinner}${beforeEarned ? ` +${beforeEarned}` : ""}`,
              after: `${afterWinner}${afterEarned ? ` +${afterEarned}` : ""}`,
              swing: afterEarned - beforeEarned,
            });
          }
        }
      }
    }
  }
  return {
    versionX: botById(versionXId), versionY: botById(versionYId),
    opponentIds, seeds, runs, flipped,
    summary: {
      duelsPlayed, xWins, yWins, draws,
      xAverage: duelsPlayed ? xScore / duelsPlayed : 0,
      yAverage: duelsPlayed ? yScore / duelsPlayed : 0,
      averageDelta: duelsPlayed ? (yScore - xScore) / duelsPlayed : 0,
      flippedOrders: flipped.length,
    },
  };
}

// ------------------------------------------------- export and import --
export function exportDuelLog(duel) {
  // The full log as JSON: seed, bots, both playings row by row, totals,
  // and the hash. Importing it re-runs the duel and checks the hash,
  // so a tampered or truncated log is caught, not replayed blindly.
  return JSON.stringify({
    format: "botarena-duel-log/v1",
    seed: duel.seed,
    botA: duel.botA.id,
    botB: duel.botB.id,
    tiePrioritySeat: duel.tiePrioritySeat,
    orders: duel.orders,
    playings: duel.playings.map((playing) => ({
      index: playing.index, seatA: playing.seatA, seatB: playing.seatB,
      scoreA: playing.scoreA, scoreB: playing.scoreB,
      rows: playing.rows.map((row) => ({
        order: row.order, size: row.size, ceiling: row.ceiling, cost: row.cost,
        bidA: row.bidA, bidB: row.bidB, winner: row.winner, earned: row.earned,
        capacityA: row.capacityA, capacityB: row.capacityB,
        scoreA: row.scoreA, scoreB: row.scoreB, reason: row.reason,
      })),
    })),
    totalA: duel.totalA, totalB: duel.totalB, winner: duel.winner,
    hash: duel.hash,
  }, null, 2);
}

export function importDuelLog(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    return { ok: false, error: `Not JSON: ${error.message}` };
  }
  if (!parsed || parsed.format !== "botarena-duel-log/v1") {
    return { ok: false, error: "Missing format \"botarena-duel-log/v1\"." };
  }
  if (!BOT_VERSIONS.some((bot) => bot.id === parsed.botA)
    || !BOT_VERSIONS.some((bot) => bot.id === parsed.botB)) {
    return { ok: false, error: "Unknown bot id in the log; only shipped bots can be replayed." };
  }
  const rerun = runDuel(parsed.botA, parsed.botB, parsed.seed);
  if (rerun.hash !== parsed.hash) {
    return {
      ok: false,
      error: `Hash mismatch: log says ${parsed.hash}, re-running seed ${parsed.seed} gives ${rerun.hash}. The log was changed after export.`,
      duel: rerun,
    };
  }
  return { ok: true, duel: rerun, hash: rerun.hash };
}
