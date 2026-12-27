// BotArena UI: five screens over one deterministic engine.
// Arena (live duel), Replay (step a finished duel from its seed),
// Leaderboard (round-robin league), Compare (version X vs version Y),
// Developer (bot interface + duel-log export/import). Every number on
// every screen comes from runDuel / runLeague / compareVersions in
// engine.js — nothing here is hard-coded results.
import {
  BOTS, BOT_VERSIONS, botById, runDuel, runLeague, compareVersions,
  exportDuelLog, importDuelLog, ORDERS_PER_DUEL, START_CAPACITY,
  TIE_PRIORITY_SEAT,
} from "./engine.js";

const params = new URLSearchParams(location.search);
const shot = params.get("shot");

const state = {
  screen: "arena",
  botA: "taktik",
  botB: "kalkuel",
  seed: 555,
  duel: null,
  cursor: 0, // flat index across both playings: 0..59
  playing: false,
  timer: null,
  leagueSeed: 42,
  league: null,
  versionX: "taktik",
  versionY: "taktik-v2",
  compare: null,
  devStatus: "",
  devStatusOk: true,
  logText: "",
};

function esc(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function fmt(n, digits = 1) {
  return Number(n).toFixed(digits);
}

function currentRow() {
  const playingIndex = state.cursor < ORDERS_PER_DUEL ? 0 : 1;
  const rowIndex = state.cursor % ORDERS_PER_DUEL;
  return {
    playing: state.duel.playings[playingIndex],
    row: state.duel.playings[playingIndex].rows[rowIndex],
    playingIndex,
    rowIndex,
  };
}

function seatBots(playing) {
  return { A: botById(playing.seatA), B: botById(playing.seatB) };
}

function totalsSoFar() {
  // Per-bot totals up to the cursor, across both playings, so the
  // running score always answers "who is ahead in the duel right now".
  let a = 0;
  let b = 0;
  state.duel.playings.forEach((playing, p) => {
    playing.rows.forEach((row, r) => {
      if (p * ORDERS_PER_DUEL + r > state.cursor) return;
      const earnedByA = row.winner === "A" ? row.earned : 0;
      const earnedByB = row.winner === "B" ? row.earned : 0;
      if (p === 0) { a += earnedByA; b += earnedByB; }
      else { b += earnedByA; a += earnedByB; }
    });
  });
  return { a, b };
}

function seedBanner(note) {
  return `
  <div class="seed-banner" aria-label="Seed and duel log hash">
    <div><div class="label">Seed</div><div class="big">${state.duel.seed}</div></div>
    <div><div class="label">Duel-log hash</div><div class="big hash">${state.duel.hash}</div></div>
    <div class="note">${note}</div>
  </div>`;
}

function botOptions(selected, versions = false) {
  const list = versions ? BOT_VERSIONS : BOTS;
  return list.map((bot) => {
    const label = versions ? bot.label : bot.name;
    return `<option value="${bot.id}"${bot.id === selected ? " selected" : ""}>${esc(label)}</option>`;
  }).join("");
}

function duelControls() {
  return `
  <div class="controls">
    <div class="field"><label for="bot-a">Bot A</label>
      <select id="bot-a">${botOptions(state.botA, true)}</select></div>
    <div class="field"><label for="bot-b">Bot B</label>
      <select id="bot-b">${botOptions(state.botB, true)}</select></div>
    <div class="field"><label for="seed">Seed</label>
      <input id="seed" type="number" value="${state.seed}" step="1"></div>
    <button class="btn primary" id="new-duel">Deal this duel</button>
    <button class="btn" id="random-seed">Random seed</button>
    <div class="transport" role="group" aria-label="Playback">
      <button class="btn" id="step-back" ${state.cursor <= 0 ? "disabled" : ""}>◀ Step</button>
      <button class="btn primary" id="play-pause">${state.playing ? "❚❚ Pause" : "▶ Play"}</button>
      <button class="btn" id="step-fwd" ${state.cursor >= 59 ? "disabled" : ""}>Step ▶</button>
      <span class="pos" id="pos-label"></span>
    </div>
  </div>`;
}

function bidSeal(bot, bid, judged, row, seat) {
  const won = row.winner === seat;
  if (bid === null) {
    return `<div class="bid-seal passed"><div class="bid-label">Sealed bid</div>
      <div class="bid-value">PASS</div><div class="bid-note">${esc(bot.name)} sat this order out</div></div>`;
  }
  const note = judged.valid
    ? (won ? `lowest valid bid — earns ${bid} − ${row.cost} = ${row.earned}` : "valid, but not the lowest")
    : `invalid: ${judged.why}`;
  return `<div class="bid-seal${judged.valid ? "" : " invalid"}">
    <div class="bid-label">Sealed bid</div><div class="bid-value">${bid}</div>
    <div class="bid-note">${esc(note)}</div>
    ${won ? `<span class="earned-chip">+${row.earned} points · −${row.size} capacity</span>` : ""}
  </div>`;
}

function botCard(seat, bot, score, capacity, bid, judged, row) {
  const won = row.winner === seat;
  return `
  <section class="bot-card seat-${seat.toLowerCase()}${won ? " winner" : ""}" aria-label="Seat ${seat}: ${esc(bot.name)}">
    <div class="seat-tag">Seat ${seat}${seat === TIE_PRIORITY_SEAT ? " · wins ties" : ""}</div>
    <div class="bot-name">${esc(bot.label || bot.name)}</div>
    <div class="bot-tagline">${esc(bot.tagline)}</div>
    <div class="bot-score">${score}<small> PTS</small></div>
    <div class="capacity">
      <div class="cap-head"><span>Capacity left</span><b>${capacity} / ${START_CAPACITY} units</b></div>
      <div class="cap-bar"><div class="cap-fill" style="width:${(capacity / START_CAPACITY) * 100}%"></div></div>
    </div>
    ${bidSeal(bot, bid, judged, row, seat)}
  </section>`;
}

function orderStrip() {
  const { playing, rowIndex } = currentRow();
  const pips = playing.rows.map((row, i) => {
    const cls = i > rowIndex ? "" : row.winner === "A" ? "won-a" : row.winner === "B" ? "won-b" : "won-none";
    return `<button class="pip ${cls}${i === rowIndex ? " current" : ""}" data-goto="${i}"
      title="Order ${row.order}: size ${row.size}, ceiling ${row.ceiling}">${row.order}</button>`;
  }).join("");
  const bots = seatBots(playing);
  return `
  <div class="strip" aria-label="All 30 orders of this playing">${pips}</div>
  <div class="strip-legend">
    <span><span class="sw" style="background:#35b5a5"></span>${esc(bots.A.name)} (Seat A)</span>
    <span><span class="sw" style="background:#e0654f"></span>${esc(bots.B.name)} (Seat B)</span>
    <span><span class="sw" style="background:#555"></span>nobody — no valid bid</span>
    <span>Click any order to jump the replay there.</span>
  </div>`;
}

function ledgerTable(limit = 8) {
  const { playing, rowIndex } = currentRow();
  const bots = seatBots(playing);
  const start = Math.max(0, Math.min(rowIndex - 2, ORDERS_PER_DUEL - limit));
  const rows = playing.rows.slice(start, start + limit).map((row, offset) => {
    const i = start + offset;
    const future = i > rowIndex;
    const winner = future ? "·" : row.winner === "A"
      ? `<span class="win-a">${esc(bots.A.name)}</span>`
      : row.winner === "B" ? `<span class="win-b">${esc(bots.B.name)}</span>`
      : `<span class="win-none">nobody</span>`;
    return `<tr class="${i === rowIndex ? "current" : future ? "future" : ""}">
      <td>${row.order}</td><td class="num">${row.size}</td><td class="num">${row.ceiling}</td>
      <td class="num">${future ? "sealed" : row.bidA ?? "pass"}</td>
      <td class="num">${future ? "sealed" : row.bidB ?? "pass"}</td>
      <td>${winner}</td><td class="num">${future ? "" : row.earned ? `+${row.earned}` : "0"}</td>
      <td class="num">${future ? "" : `${row.scoreA} – ${row.scoreB}`}</td></tr>`;
  }).join("");
  return `
  <table class="ledger" aria-label="Order ledger">
    <thead><tr><th>Order</th><th class="num">Size</th><th class="num">Ceiling</th>
    <th class="num">${esc(bots.A.name)} bid</th><th class="num">${esc(bots.B.name)} bid</th>
    <th>Winner</th><th class="num">Earned</th><th class="num">Score A–B</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function arenaScreen(replayMode) {
  const { playing, row, playingIndex } = currentRow();
  const bots = seatBots(playing);
  const totals = totalsSoFar();
  const duelDone = state.cursor >= 59;
  const verdict = duelDone
    ? (state.duel.winner
      ? `${state.duel.winner === "A" ? state.duel.botA.label : state.duel.botB.label} wins the duel ${Math.max(state.duel.totalA, state.duel.totalB)} – ${Math.min(state.duel.totalA, state.duel.totalB)}.`
      : `The duel is a draw, ${state.duel.totalA} – ${state.duel.totalB}.`)
    : "";
  return `
  ${seedBanner(replayMode
    ? "Replay opened from this seed alone. Step through every order; the hash proves the log is the same one the arena dealt."
    : "Same seed, same two bots, same duel log — every time. The hash is over all 60 orders of both playings.")}
  ${duelControls()}
  <div class="arena-grid">
    ${botCard("A", bots.A, row.scoreA, row.capacityA, row.bidA, row.judgedA, row)}
    <section class="order-card" aria-label="Current order">
      <div class="order-kicker">${replayMode ? "Replay" : "Live duel"} · Playing ${playingIndex + 1} of 2 · seats ${playingIndex === 0 ? "as drawn" : "swapped"}</div>
      <div class="order-title">Order ${row.order} of ${ORDERS_PER_DUEL}</div>
      <div class="order-facts">
        <div class="fact"><div class="fact-value">${row.size}</div><div class="fact-label">Capacity units</div></div>
        <div class="fact ceiling"><div class="fact-value">${row.ceiling}</div><div class="fact-label">Price ceiling</div></div>
        <div class="fact"><div class="fact-value">${row.cost}</div><div class="fact-label">Cost · 3 / unit</div></div>
      </div>
      <div class="reason">${esc(row.reason)}</div>
      <p class="rules-line">A bid must be an integer <b>above cost</b> and <b>not above the ceiling</b>;
      the <b>lowest valid bid</b> wins and earns bid − cost. Equal bids go to <b>Seat ${TIE_PRIORITY_SEAT}</b> (fixed priority).
      Duel total so far: <b>${esc(state.duel.botA.label)} ${totals.a} – ${totals.b} ${esc(state.duel.botB.label)}</b>${verdict ? `<br><b>${esc(verdict)}</b>` : ""}</p>
    </section>
    ${botCard("B", bots.B, row.scoreB, row.capacityB, row.bidB, row.judgedB, row)}
  </div>
  ${orderStrip()}
  <div class="panel" style="margin-top:14px">${ledgerTable(6)}</div>`;
}

function leagueScreen() {
  const league = state.league;
  const rows = league.rows.map((row) => {
    const bot = botById(row.id);
    return `<tr class="${row.rank === 1 ? "champion" : ""}">
      <td><span class="rank-badge">${row.rank}</span></td>
      <td class="bot-cell"><b>${esc(row.name)}</b><span>${esc(bot.tagline)}</span></td>
      <td class="num">${row.played}</td><td class="num">${row.wins}</td>
      <td class="num">${row.draws}</td><td class="num">${row.losses}</td>
      <td class="num points">${row.points}</td>
      <td class="num">${fmt(row.averageScore)}</td>
      <td class="num">${row.scoreFor} – ${row.scoreAgainst}</td></tr>`;
  }).join("");
  const duels = league.duels.map((duel) => {
    const winner = duel.winner === "A" ? duel.botA.name : duel.winner === "B" ? duel.botB.name : "draw";
    return `<div class="mini-duel"><span><b>${esc(duel.botA.name)}</b> vs <b>${esc(duel.botB.name)}</b></span>
      <span>${duel.totalA} – ${duel.totalB} · ${esc(winner)}</span>
      <span class="hash">#${duel.hash}</span></div>`;
  }).join("");
  return `
  <div class="controls">
    <div class="field"><label for="league-seed">League seed</label>
      <input id="league-seed" type="number" value="${state.leagueSeed}" step="1"></div>
    <button class="btn primary" id="run-league">Run round-robin</button>
    <span class="pos" style="color:#b9c4bb;font-weight:700">Every pair, both seat orders inside each duel · 3 pts a win, 1 a draw</span>
  </div>
  <div class="two-col">
    <section class="panel">
      <h2>League table</h2>
      <p class="sub">All ${BOTS.length} built-in bots, ${league.duels.length} duels on seed ${league.seed}.
      Average score is per duel across both playings. Sprint wins orders and starves on
      one-point margins; the table rewards duels won, not orders taken.</p>
      <table class="ledger" aria-label="Leaderboard">
        <thead><tr><th>#</th><th>Bot</th><th class="num">P</th><th class="num">W</th>
        <th class="num">D</th><th class="num">L</th><th class="num">Pts</th>
        <th class="num">Avg score</th><th class="num">For – against</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    <section class="panel">
      <h2>Every duel</h2>
      <p class="sub">Each line is a full duel: 30 orders, seats swapped, replayable from
      seed ${league.seed} and checkable by its log hash.</p>
      <div class="mini-duels">${duels}</div>
    </section>
  </div>`;
}

function compareScreen() {
  const cmp = state.compare;
  const s = cmp.summary;
  const runRows = cmp.runs.map((run) => `<tr>
    <td>${esc(run.opponentName)}</td><td class="num">${run.seed}</td>
    <td class="num">${run.xScore} – ${run.xAgainst} (${run.xResult})</td>
    <td class="num">${run.yScore} – ${run.yAgainst} (${run.yResult})</td>
    <td class="num ${run.delta >= 0 ? "delta-pos" : "delta-neg"}">${run.delta >= 0 ? "+" : ""}${run.delta}</td></tr>`).join("");
  const flippedRows = cmp.flipped.slice(0, 60).map((flip) => `<tr>
    <td>${esc(flip.opponentName)}</td><td class="num">${flip.seed}</td>
    <td class="num">P${flip.playing} · #${flip.order}</td>
    <td class="num">${flip.size}u / ≤${flip.ceiling}</td>
    <td>${esc(flip.before)}</td><td>${esc(flip.after)}</td>
    <td class="num ${flip.swing >= 0 ? "delta-pos" : "delta-neg"}">${flip.swing >= 0 ? "+" : ""}${flip.swing}</td></tr>`).join("");
  return `
  <div class="controls">
    <div class="field"><label for="version-x">Version X (before)</label>
      <select id="version-x">${botOptions(state.versionX, true)}</select></div>
    <div class="field"><label for="version-y">Version Y (after)</label>
      <select id="version-y">${botOptions(state.versionY, true)}</select></div>
    <button class="btn primary" id="run-compare">Compare on identical tasks</button>
    <span style="color:#b9c4bb;font-weight:700">Same 3 opponents (Sprint, Marge, Schild) · same 5 seeds (1, 7, 42, 99, 2026)</span>
  </div>
  <section class="panel">
    <h2>${esc(cmp.versionX.label)} → ${esc(cmp.versionY.label)}</h2>
    <p class="sub">Identical opponents, identical seeds, identical order sequences — the only
    difference is the bot version. Every order whose winner or earnings changed is listed below.</p>
    <div class="summary-strip">
      <div class="fact"><div class="fact-value">${s.xWins} → ${s.yWins}</div><div class="fact-label">Duels won of ${s.duelsPlayed}</div></div>
      <div class="fact"><div class="fact-value">${fmt(s.xAverage, 0)} → ${fmt(s.yAverage, 0)}</div><div class="fact-label">Average score</div></div>
      <div class="fact"><div class="fact-value ${s.averageDelta >= 0 ? "delta-pos" : "delta-neg"}">${s.averageDelta >= 0 ? "+" : ""}${fmt(s.averageDelta)}</div><div class="fact-label">Avg score delta</div></div>
      <div class="fact"><div class="fact-value">${s.flippedOrders}</div><div class="fact-label">Orders changed</div></div>
    </div>
    <div class="two-col">
      <div>
        <h3 style="margin:6px 0">Duel by duel</h3>
        <table class="ledger" aria-label="Comparison runs">
          <thead><tr><th>Opponent</th><th class="num">Seed</th><th class="num">X score</th>
          <th class="num">Y score</th><th class="num">Δ</th></tr></thead>
          <tbody>${runRows}</tbody>
        </table>
      </div>
      <div>
        <h3 style="margin:6px 0">Orders where the result changed</h3>
        <div class="scroll-box">
        <table class="ledger" aria-label="Changed orders">
          <thead><tr><th>Vs</th><th class="num">Seed</th><th class="num">Order</th>
          <th class="num">Size/ceil</th><th>Before</th><th>After</th><th class="num">Swing</th></tr></thead>
          <tbody>${flippedRows || `<tr><td colspan="7">No order changed: the versions play identically on these tasks.</td></tr>`}</tbody>
        </table>
        </div>
        ${cmp.flipped.length > 60 ? `<p class="sub" style="margin-top:8px">Showing the first 60 of ${cmp.flipped.length} changed orders.</p>` : ""}
      </div>
    </div>
  </section>`;
}

function developerScreen() {
  const roster = BOTS.map((bot) => `
    <div class="roster-card"><h3>${esc(bot.name)}</h3>
      <div class="tag">${esc(bot.tagline)}</div><p>${esc(bot.blurb)}</p></div>`).join("");
  return `
  <section class="panel">
    <h2>Developer page</h2>
    <p class="sub">A bot is a JavaScript function. It receives the visible state — order size,
    price ceiling, its own remaining capacity and score, orders left, the revealed history,
    and its own seeded random stream — and returns one integer bid, or <b>null</b> to pass.
    It never sees the opponent's hidden bid. Return anything illegal (at or below cost,
    above the ceiling, more than your capacity can carry) and the order is simply lost;
    the replay says why.</p>
    <pre class="code"><span class="cm">// game/src/engine.js — add your bot to BOTS and it joins the league.</span>
{
  id: "my-bot",
  name: "My Bot",
  tagline: "What it does, in five words",
  decide(state) {
    <span class="cm">// state: { orderIndex, ordersLeft, size, ceiling, cost,</span>
    <span class="cm">//          capacityLeft, score, history, random }</span>
    if (state.capacityLeft &lt; state.size) return null;  <span class="cm">// pass</span>
    const wanted = state.cost + 2;                    <span class="cm">// integer bid</span>
    return wanted &lt;= state.ceiling ? wanted : null;
  },
}</pre>
    <div class="bot-roster">${roster}</div>
    <h2 style="margin-top:20px">Duel log: export &amp; import</h2>
    <p class="sub">Export writes the full duel log as JSON — seed, bots, both playings row by
    row, totals, and the log hash. Import re-runs the duel from the seed and refuses the log
    if the hash does not match, so a changed log is caught instead of replayed.</p>
    <div class="controls">
      <button class="btn primary" id="export-log">Export current duel log</button>
      <button class="btn" id="download-log">Download .json</button>
      <button class="btn" id="import-log">Import &amp; verify</button>
      <span style="color:#b9c4bb;font-weight:700">Current duel: ${esc(state.duel.botA.label)} vs ${esc(state.duel.botB.label)}, seed ${state.duel.seed}, hash ${state.duel.hash}</span>
    </div>
    ${state.devStatus ? `<div class="status-line ${state.devStatusOk ? "ok" : "bad"}">${esc(state.devStatus)}</div>` : ""}
    <textarea class="log-box" id="log-text" aria-label="Duel log JSON"
      placeholder="Export a duel log here, or paste one to import and verify it.">${esc(state.logText)}</textarea>
  </section>`;
}

const SCREENS = [
  ["arena", "Arena"],
  ["replay", "Replay"],
  ["league", "Leaderboard"],
  ["compare", "Version compare"],
  ["developer", "Developer"],
];

function render() {
  const tabs = SCREENS.map(([id, label]) =>
    `<button data-screen="${id}" class="${state.screen === id ? "active" : ""}">${label}</button>`).join("");
  let body = "";
  if (state.screen === "arena") body = arenaScreen(false);
  else if (state.screen === "replay") body = arenaScreen(true);
  else if (state.screen === "league") body = leagueScreen();
  else if (state.screen === "compare") body = compareScreen();
  else body = developerScreen();
  document.getElementById("app").innerHTML = `
    <header class="masthead">
      <div class="brand">
        <h1>BotArena <span class="ledger">· The Sealed Ledger</span></h1>
        <p><b>6 deterministic bots</b> · <b>30 sealed-bid delivery orders</b>, played twice with seats
        swapped · step any loss move by move · round-robin league · version-vs-version diff.</p>
      </div>
      <nav class="tabs" aria-label="Screens">${tabs}</nav>
    </header>
    ${body}
    <footer class="foot">Rules of the discipline: each bot starts a playing with 24 capacity units.
    Cost is 3 points per unit. A valid bid is an integer above cost, not above the ceiling, and
    within remaining capacity; the lowest valid bid wins, equal bids go to Seat ${TIE_PRIORITY_SEAT},
    and the winner earns bid − cost. An order with no valid bid goes to nobody.
    Everything runs offline from these files; no network requests, no tracking.</footer>`;
  bind();
  const pos = document.getElementById("pos-label");
  if (pos) {
    const { playingIndex, row } = currentRow();
    pos.textContent = `Playing ${playingIndex + 1} · order ${row.order}/${ORDERS_PER_DUEL}`;
  }
}

function stopPlayback() {
  state.playing = false;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

function dealDuel(cursor = 0) {
  stopPlayback();
  state.duel = runDuel(state.botA, state.botB, state.seed);
  state.cursor = cursor;
}

function bind() {
  document.querySelectorAll("[data-screen]").forEach((button) => {
    button.addEventListener("click", () => {
      stopPlayback();
      state.screen = button.dataset.screen;
      if (state.screen === "replay" && state.cursor === 0) state.cursor = 42;
      render();
    });
  });
  const on = (id, event, handler) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
  };
  on("bot-a", "change", (e) => { state.botA = e.target.value; dealDuel(state.cursor); render(); });
  on("bot-b", "change", (e) => { state.botB = e.target.value; dealDuel(state.cursor); render(); });
  on("new-duel", "click", () => {
    state.seed = Math.trunc(Number(document.getElementById("seed").value)) || 0;
    dealDuel(0);
    render();
  });
  on("random-seed", "click", () => {
    state.seed = Math.floor(Math.random() * 100000);
    dealDuel(0);
    render();
  });
  on("step-back", "click", () => { stopPlayback(); state.cursor = Math.max(0, state.cursor - 1); render(); });
  on("step-fwd", "click", () => { stopPlayback(); state.cursor = Math.min(59, state.cursor + 1); render(); });
  on("play-pause", "click", () => {
    if (state.playing) { stopPlayback(); render(); return; }
    if (state.cursor >= 59) state.cursor = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      if (state.cursor >= 59) { stopPlayback(); render(); return; }
      state.cursor += 1;
      render();
    }, 650);
    render();
  });
  document.querySelectorAll("[data-goto]").forEach((pip) => {
    pip.addEventListener("click", () => {
      stopPlayback();
      const playingIndex = state.cursor < ORDERS_PER_DUEL ? 0 : 1;
      state.cursor = playingIndex * ORDERS_PER_DUEL + Number(pip.dataset.goto);
      render();
    });
  });
  on("run-league", "click", () => {
    state.leagueSeed = Math.trunc(Number(document.getElementById("league-seed").value)) || 0;
    state.league = runLeague(state.leagueSeed);
    render();
  });
  on("version-x", "change", (e) => { state.versionX = e.target.value; runCompare(); render(); });
  on("version-y", "change", (e) => { state.versionY = e.target.value; runCompare(); render(); });
  on("run-compare", "click", () => { runCompare(); render(); });
  on("export-log", "click", () => {
    state.logText = exportDuelLog(state.duel);
    state.devStatus = `Exported ${state.duel.botA.label} vs ${state.duel.botB.label}, seed ${state.duel.seed}, hash ${state.duel.hash}.`;
    state.devStatusOk = true;
    render();
  });
  on("download-log", "click", () => {
    const text = state.logText || exportDuelLog(state.duel);
    const blob = new Blob([text], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-seed${state.duel.seed}-${state.duel.hash}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  });
  on("import-log", "click", () => {
    const text = document.getElementById("log-text").value;
    state.logText = text;
    const result = importDuelLog(text);
    if (result.ok) {
      state.duel = result.duel;
      state.botA = result.duel.botA.id;
      state.botB = result.duel.botB.id;
      state.seed = result.duel.seed;
      state.cursor = 59;
      state.devStatus = `Verified: re-running seed ${result.duel.seed} reproduces hash ${result.hash}. Open Replay to step through it.`;
      state.devStatusOk = true;
    } else {
      state.devStatus = `Import refused: ${result.error}`;
      state.devStatusOk = false;
    }
    render();
  });
}

function runCompare() {
  state.compare = compareVersions(
    state.versionX, state.versionY,
    ["sprint", "marge", "schild"], [1, 7, 42, 99, 2026],
  );
}

// Screenshot presets: real states of the real app, dealt from seeds.
// ?shot=arena|replay|league|compare&seed=N
function applyShotPreset() {
  const seedParam = Number(params.get("seed"));
  if (Number.isFinite(seedParam) && params.has("seed")) {
    state.seed = Math.trunc(seedParam);
    state.leagueSeed = Math.trunc(seedParam);
  }
  dealDuel(0);
  state.league = runLeague(state.leagueSeed);
  runCompare();
  if (shot === "arena") { state.screen = "arena"; state.cursor = 12; }
  else if (shot === "replay") { state.screen = "replay"; state.cursor = 42; }
  else if (shot === "league") { state.screen = "league"; }
  else if (shot === "compare") { state.screen = "compare"; }
  else if (shot === "developer") { state.screen = "developer"; state.logText = exportDuelLog(state.duel); }
}

applyShotPreset();
render();
