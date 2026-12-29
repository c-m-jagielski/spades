/* Draws the state, turns clicks into engine actions, and runs the bots' turns. */
(() => {
  "use strict";

  const E = globalThis.SpadesEngine;
  const HUMAN = 0;
  const NAMES = ["You", "West", "North", "East"];
  const TEAMS = ["You & North", "West & East"];
  const GLYPH = { S: "\u2660\uFE0E", H: "\u2665\uFE0E", C: "\u2663\uFE0E", D: "\u2666\uFE0E" };
  const SUIT_NAME = { S: "spades", H: "hearts", C: "clubs", D: "diamonds" };
  const DELAY = { bid: 450, play: 550, trickEnd: 1300 }; // ms
  const SAVE_KEY = "spades.v1";

  const $ = (id) => document.getElementById(id);
  let state;
  let timer = null;
  let gameId = 0; // bumped on new game, so a slow AI answer for an old game is ignored

  /* ---------- Save / load (this browser only) ---------- */

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch { /* storage unavailable */ }
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
  }

  /* ---------- Game loop ---------- */

  function start(target) {
    gameId++;
    $("warning").hidden = true;
    setState(E.newGame({ target }));
  }

  function dispatch(action) { setState(E.apply(state, action)); }

  function setState(next) {
    state = next;
    save();
    render();
    clearTimeout(timer);
    if (state.phase === "trickEnd") {
      timer = setTimeout(() => dispatch({ type: "nextTrick" }), DELAY.trickEnd);
    } else if ((state.phase === "bid" || state.phase === "play") && state.turn !== HUMAN) {
      timer = setTimeout(botTurn, DELAY[state.phase]);
    }
  }

  async function botTurn() {
    const id = gameId;
    const player = state.turn;
    const bidding = state.phase === "bid";
    const view = E.viewFor(state, player);
    const legal = view.legal.map((c) => c.id); // captured before the AI can touch view
    let action;
    try {
      if (bidding) {
        const bid = await SpadesAI.chooseBid(view);
        if (!Number.isInteger(bid) || bid < 0 || bid > 13) throw new Error(`chooseBid returned ${bid}`);
        action = { type: "bid", player, bid };
      } else {
        const card = await SpadesAI.chooseCard(view);
        if (!card || !legal.includes(card.id)) throw new Error(`chooseCard returned ${JSON.stringify(card)}`);
        action = { type: "play", player, cardId: card.id };
      }
    } catch (err) {
      if (id !== gameId) return;
      console.error(`AI error, seat ${player} (${NAMES[player]})`, err, E.viewFor(state, player));
      $("warning").textContent = `AI error for ${NAMES[player]}: ${err.message}. Used a random move; see console.`;
      $("warning").hidden = false;
      action = bidding
        ? { type: "bid", player, bid: 1 + Math.floor(Math.random() * 4) }
        : { type: "play", player, cardId: legal[Math.floor(Math.random() * legal.length)] };
    }
    if (id === gameId) dispatch(action);
  }

  /* ---------- Rendering ---------- */

  const bidText = (bid) => (bid === null ? "no bid yet" : bid === 0 ? "bid nil" : `bid ${bid}`);
  const cardFace = (c) =>
    `<span class="corner">${E.rankName(c.rank)}<br>${GLYPH[c.suit]}</span><span class="pip">${GLYPH[c.suit]}</span>`;
  const cardClass = (c) => `card ${c.suit === "H" || c.suit === "D" ? "red" : ""}`;
  const cardLabel = (c) =>
    `${{ 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" }[c.rank] || c.rank} of ${SUIT_NAME[c.suit]}`;

  function render() {
    renderScores();
    renderSeats();
    renderCenter();
    renderHand();
    $("status").textContent = statusText();
    renderSummary();
  }

  function renderScores() {
    $("scores").innerHTML = TEAMS.map((name, t) => {
      const bids = [state.bids[t], state.bids[t + 2]];
      const took = state.tricks[t] + state.tricks[t + 2];
      const progress = bids.includes(null) ? "bidding" : `${took} of ${bids[0] + bids[1]} tricks`;
      const bags = state.bags[t];
      return `<div class="team">${name}<b>${state.scores[t]}</b>
        <small>${progress}, ${bags} ${bags === 1 ? "bag" : "bags"}</small></div>`;
    }).join("");
  }

  function renderSeats() {
    for (let p = 0; p < 4; p++) {
      const seat = $(`seat-${p}`);
      const active = state.turn === p && (state.phase === "bid" || state.phase === "play");
      seat.classList.toggle("active", active);
      const detail = state.bids[p] === null || state.phase === "bid"
        ? bidText(state.bids[p]) : `${bidText(state.bids[p])}, took ${state.tricks[p]}`;
      seat.innerHTML = `<strong>${NAMES[p]}</strong><span>${detail}</span>`;
    }
  }

  function renderCenter() {
    const center = $("center");
    if (state.phase === "bid") {
      if (state.turn !== HUMAN) { center.innerHTML = ""; return; }
      const buttons = Array.from({ length: 14 }, (_, n) =>
        `<button type="button" data-bid="${n}">${n || "Nil"}</button>`).join("");
      center.innerHTML = `<div id="bids"><p>How many tricks will you take?</p><div>${buttons}</div></div>`;
      return;
    }
    const winner = state.phase === "trickEnd" ? E.trickWinner(state.trick) : null;
    center.innerHTML = `<div id="trick">${state.trick.map(({ player, card }, i) => {
      const fresh = i === state.trick.length - 1 ? "fresh" : "";
      return `<div class="${cardClass(card)} p${player} ${fresh} ${player === winner ? "win" : ""}"
        role="img" aria-label="${NAMES[player]}: ${cardLabel(card)}">${cardFace(card)}</div>`;
    }).join("")}</div>`;
  }

  function renderHand() {
    const el = $("hand");
    const hadFocus = el.contains(document.activeElement);
    const legal = new Set(E.viewFor(state, HUMAN).legal.map((c) => c.id));
    el.classList.toggle("my-turn", legal.size > 0);
    el.innerHTML = E.sortHand(state.hands[HUMAN]).map((c) =>
      `<li><button type="button" class="${cardClass(c)}" data-card="${c.id}" aria-label="${cardLabel(c)}"
        ${legal.has(c.id) ? "" : "disabled"}>${cardFace(c)}</button></li>`).join("");
    // Keep keyboard play going: the clicked card is gone, so refocus on your next turn.
    if (hadFocus) keepFocus = true;
    if (keepFocus && legal.size) {
      el.querySelector("button:enabled").focus();
      keepFocus = false;
    }
  }
  let keepFocus = false;

  function statusText() {
    const mine = state.turn === HUMAN;
    switch (state.phase) {
      case "bid": return mine ? "Your bid" : `${NAMES[state.turn]} is bidding`;
      case "play":
        if (!mine) return `${NAMES[state.turn]}'s turn`;
        if (!state.trick.length) return state.spadesBroken ? "Your lead" : "Your lead (spades not broken)";
        {
          const led = state.trick[0].card.suit;
          return state.hands[HUMAN].some((c) => c.suit === led)
            ? `Your turn: follow ${SUIT_NAME[led]}` : `Your turn: no ${SUIT_NAME[led]}, play anything`;
        }
      case "trickEnd": return mine ? "You take the trick" : `${NAMES[state.turn]} takes the trick`;
      default: return "";
    }
  }

  function renderSummary() {
    const dialog = $("summary");
    const over = state.phase === "gameOver";
    if (!over && state.phase !== "handEnd") { if (dialog.open) dialog.close(); return; }
    const signed = (n) => (n > 0 ? `+${n}` : String(n).replace("-", "\u2212"));
    const row = (label, get, cls = "") =>
      `<tr class="${cls}"><th scope="row">${label}</th>${state.lastHand.map((r, t) => `<td>${get(r, t)}</td>`).join("")}</tr>`;
    const any = (key) => state.lastHand.some((r) => r[key] !== 0);
    dialog.innerHTML = `
      <h2 id="summary-title">${over ? (state.winner === 0 ? "You win the game" : "West & East win the game") : `Hand ${state.handNumber} result`}</h2>
      <table>
        <thead><tr><td></td>${TEAMS.map((n) => `<th scope="col">${n}</th>`).join("")}</tr></thead>
        <tbody>
          ${row("Tricks / bid", (r) => `${r.tricks} / ${r.bid}`)}
          ${row("Contract", (r) => signed(r.contract))}
          ${any("nil") ? row("Nil", (r) => signed(r.nil)) : ""}
          ${row("Bags", (r) => signed(r.bags))}
          ${any("penalty") ? row(`${E.RULES.bagLimit}-bag penalty`, (r) => signed(r.penalty)) : ""}
          ${row("This hand", (r) => signed(r.total), "total")}
          ${row("Score", (r, t) => state.scores[t], "total")}
        </tbody>
      </table>
      <p class="actions"><button type="button" class="primary" data-next>${over ? "New game" : "Next hand"}</button></p>`;
    if (!dialog.open) dialog.showModal();
  }

  /* ---------- Input ---------- */

  $("center").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bid]");
    if (b) dispatch({ type: "bid", player: HUMAN, bid: Number(b.dataset.bid) });
  });
  $("hand").addEventListener("click", (e) => {
    const b = e.target.closest("[data-card]");
    if (b && !b.disabled) dispatch({ type: "play", player: HUMAN, cardId: b.dataset.card });
  });
  $("summary").addEventListener("cancel", (e) => e.preventDefault());
  $("summary").addEventListener("click", (e) => {
    if (!e.target.closest("[data-next]")) return;
    if (state.phase === "gameOver") start(state.target);
    else dispatch({ type: "nextHand" });
  });
  $("new-game").addEventListener("click", () => {
    $("setup").returnValue = "";
    $("setup").showModal();
  });
  $("setup").addEventListener("close", () => {
    if ($("setup").returnValue === "start") start(Number($("target").value));
  });

  /* ---------- Boot ---------- */

  const saved = load();
  if (saved && saved.phase && saved.hands) setState(saved);
  else start(E.RULES.defaultTarget);
})();
