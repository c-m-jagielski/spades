/*
 * Spades rules engine. No DOM, no timers, no AI.
 *
 * State only changes through apply(state, action), which returns a NEW state and
 * throws on anything illegal. That makes it safe to use for AI look-ahead too.
 *
 * Seats:  0 = you, 1 = West, 2 = North (your partner), 3 = East. Play is clockwise.
 * Teams:  seat % 2  ->  team 0 is seats 0 and 2, team 1 is seats 1 and 3.
 * Card:   { id: "AS", suit: "S", rank: 14 }   rank 2..14 (J=11 Q=12 K=13 A=14)
 *
 * Phases: bid -> play -> trickEnd -> (play | handEnd | gameOver); handEnd -> bid
 */
globalThis.SpadesEngine = (() => {
  "use strict";

  const RULES = {
    nilPoints: 100,
    bagLimit: 10,
    bagPenalty: 100,
    defaultTarget: 500,
  };

  const SUITS = ["S", "H", "C", "D"];
  const RANK_NAMES = { 11: "J", 12: "Q", 13: "K", 14: "A" };
  const rankName = (rank) => RANK_NAMES[rank] || String(rank);
  const teamOf = (player) => player % 2;
  const partnerOf = (player) => (player + 2) % 4;
  const nextPlayer = (player) => (player + 1) % 4;

  function makeDeck() {
    const deck = [];
    for (const suit of SUITS) {
      for (let rank = 2; rank <= 14; rank++) {
        deck.push({ id: rankName(rank) + suit, suit, rank });
      }
    }
    return deck;
  }

  function shuffle(cards, rng = Math.random) {
    const out = cards.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // Low to high, spades on the right.
  function sortHand(hand) {
    return hand.slice().sort(
      (a, b) => SUITS.indexOf(b.suit) - SUITS.indexOf(a.suit) || a.rank - b.rank
    );
  }

  /* ---------- Rules ---------- */

  function legalCards(hand, trick, spadesBroken) {
    if (trick.length > 0) {
      const led = trick[0].card.suit;
      const following = hand.filter((c) => c.suit === led);
      return following.length ? following : hand.slice();
    }
    if (spadesBroken) return hand.slice();
    const nonSpades = hand.filter((c) => c.suit !== "S");
    return nonSpades.length ? nonSpades : hand.slice();
  }

  // Highest spade wins, otherwise highest card of the led suit. Also works on a
  // partial trick, where it returns whoever is winning so far.
  function trickWinner(trick) {
    if (!trick.length) return null;
    let best = trick[0];
    for (const play of trick.slice(1)) {
      const sameSuit = play.card.suit === best.card.suit;
      if (sameSuit ? play.card.rank > best.card.rank : play.card.suit === "S") best = play;
    }
    return best.player;
  }

  /*
   * Score one team's hand. A nil bidder's tricks never help the partner's
   * contract; if the nil fails, those tricks count as bags.
   */
  function scoreTeam(team, bids, tricks, bagsBefore) {
    let bid = 0, contractTricks = 0, nil = 0, bags = 0;
    for (const p of [team, team + 2]) {
      if (bids[p] === 0) {
        nil += tricks[p] === 0 ? RULES.nilPoints : -RULES.nilPoints;
        bags += tricks[p];
      } else {
        bid += bids[p];
        contractTricks += tricks[p];
      }
    }
    let contract = 0;
    if (bid > 0) {
      if (contractTricks >= bid) {
        contract = 10 * bid;
        bags += contractTricks - bid;
      } else {
        contract = -10 * bid;
      }
    }
    let bagsAfter = bagsBefore + bags;
    let penalty = 0;
    while (bagsAfter >= RULES.bagLimit) {
      bagsAfter -= RULES.bagLimit;
      penalty -= RULES.bagPenalty;
    }
    return {
      bid, tricks: tricks[team] + tricks[team + 2],
      contract, nil, bags, penalty, bagsAfter,
      total: contract + nil + bags + penalty,
    };
  }

  /* ---------- State ---------- */

  function deal(state, rng) {
    const deck = shuffle(makeDeck(), rng);
    state.hands = [0, 1, 2, 3].map((p) => sortHand(deck.slice(p * 13, p * 13 + 13)));
    state.bids = [null, null, null, null];
    state.tricks = [0, 0, 0, 0];
    state.trick = [];
    state.history = [];
    state.spadesBroken = false;
    state.lastHand = null;
    state.turn = state.firstPlayer;
    state.phase = "bid";
  }

  function newGame({ target = RULES.defaultTarget, firstPlayer = 0, rng = Math.random } = {}) {
    const state = {
      target, firstPlayer, handNumber: 1,
      scores: [0, 0], bags: [0, 0], winner: null,
    };
    deal(state, rng);
    return state;
  }

  // Cards are never mutated, so sharing them between copies is fine.
  function cloneState(s) {
    return {
      ...s,
      hands: s.hands.map((h) => h.slice()),
      bids: s.bids.slice(),
      tricks: s.tricks.slice(),
      trick: s.trick.slice(),
      history: s.history.slice(),
      scores: s.scores.slice(),
      bags: s.bags.slice(),
    };
  }

  function requireTurn(state, action, phase) {
    if (state.phase !== phase) throw new Error(`Can't ${action.type} during phase "${state.phase}"`);
    if (action.player !== state.turn) throw new Error(`Not player ${action.player}'s turn`);
  }

  /*
   * Actions:
   *   { type: "bid",  player, bid }      bid 0..13, 0 = nil
   *   { type: "play", player, cardId }
   *   { type: "nextTrick" }              after trickEnd
   *   { type: "nextHand" }               after handEnd
   */
  function apply(prev, action, rng = Math.random) {
    const s = cloneState(prev);

    switch (action.type) {
      case "bid": {
        requireTurn(s, action, "bid");
        if (!Number.isInteger(action.bid) || action.bid < 0 || action.bid > 13) {
          throw new Error(`Invalid bid: ${action.bid}`);
        }
        s.bids[action.player] = action.bid;
        s.turn = nextPlayer(s.turn);
        if (s.bids.every((b) => b !== null)) s.phase = "play"; // turn is back at firstPlayer
        return s;
      }

      case "play": {
        requireTurn(s, action, "play");
        const hand = s.hands[action.player];
        const card = legalCards(hand, s.trick, s.spadesBroken).find((c) => c.id === action.cardId);
        if (!card) throw new Error(`Illegal card: ${action.cardId}`);
        s.hands[action.player] = hand.filter((c) => c.id !== card.id);
        s.trick.push({ player: action.player, card });
        if (card.suit === "S") s.spadesBroken = true;
        if (s.trick.length < 4) {
          s.turn = nextPlayer(s.turn);
        } else {
          const winner = trickWinner(s.trick);
          s.tricks[winner] += 1;
          s.history.push({ plays: s.trick.slice(), winner });
          s.turn = winner;
          s.phase = "trickEnd";
        }
        return s;
      }

      case "nextTrick": {
        if (s.phase !== "trickEnd") throw new Error("Trick isn't finished");
        s.trick = [];
        s.phase = "play";
        if (s.history.length === 13) finishHand(s);
        return s;
      }

      case "nextHand": {
        if (s.phase !== "handEnd") throw new Error("Hand isn't finished");
        s.firstPlayer = nextPlayer(s.firstPlayer);
        s.handNumber += 1;
        deal(s, rng);
        return s;
      }

      default:
        throw new Error(`Unknown action: ${action.type}`);
    }
  }

  function finishHand(s) {
    s.lastHand = [0, 1].map((t) => scoreTeam(t, s.bids, s.tricks, s.bags[t]));
    s.lastHand.forEach((r, t) => {
      s.scores[t] += r.total;
      s.bags[t] = r.bagsAfter;
    });
    const [a, b] = s.scores;
    // A tie at or above the target plays another hand.
    if (Math.max(a, b) >= s.target && a !== b) {
      s.winner = a > b ? 0 : 1;
      s.phase = "gameOver";
    } else {
      s.phase = "handEnd";
    }
  }

  /*
   * What one player is allowed to know. This is the only thing the AI receives:
   * other players' cards are never in it. It's a deep copy, so changing it is harmless.
   */
  function viewFor(state, player) {
    const hand = state.hands[player];
    return structuredClone({
      me: player,
      partner: partnerOf(player),
      hand,
      legal: state.phase === "play" && state.turn === player
        ? legalCards(hand, state.trick, state.spadesBroken) : [],
      trick: state.trick,
      ledSuit: state.trick.length ? state.trick[0].card.suit : null,
      winningPlayer: trickWinner(state.trick),
      spadesBroken: state.spadesBroken,
      bids: state.bids,
      tricks: state.tricks,
      history: state.history,
      scores: state.scores,
      bags: state.bags,
      target: state.target,
    });
  }

  return {
    RULES, SUITS, rankName, teamOf, partnerOf, nextPlayer,
    makeDeck, shuffle, sortHand, legalCards, trickWinner, scoreTeam,
    newGame, apply, viewFor,
  };
})();

if (typeof module !== "undefined") module.exports = globalThis.SpadesEngine;
