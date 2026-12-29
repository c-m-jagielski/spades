// Run with: node test.js [games]
// Checks the rules, then plays full games using ai.js in all four seats.
const assert = require("node:assert/strict");
const E = require("./engine.js");
const AI = require("./ai.js");

const card = (id) => E.makeDeck().find((c) => c.id === id);
const cards = (s) => s.split(" ").map(card);
const trick = (s) => cards(s).map((c, player) => ({ player, card: c }));
const ids = (list) => list.map((c) => c.id).join(" ");

// Legal moves
assert.equal(ids(E.legalCards(cards("AS 2H 3H 4D"), trick("KH"), false)), "2H 3H");
assert.equal(ids(E.legalCards(cards("AS 4D"), trick("KH"), false)), "AS 4D");
assert.equal(ids(E.legalCards(cards("AS 4D"), [], false)), "4D");
assert.equal(ids(E.legalCards(cards("AS 4D"), [], true)), "AS 4D");
assert.equal(ids(E.legalCards(cards("AS 2S"), [], false)), "AS 2S");

// Trick winner
assert.equal(E.trickWinner(trick("10H KH AD 2H")), 1);
assert.equal(E.trickWinner(trick("AH 2S KH 3S")), 3);
assert.equal(E.trickWinner(trick("2C AD AH KD")), 0);

// Scoring: (bids, tricks, bags before) for team 0
const score = (bids, tricks, bags = 0) => E.scoreTeam(0, bids, tricks, bags);
assert.equal(score([3, 0, 4, 0], [4, 3, 4, 2]).total, 71);         // made 7, one bag
assert.equal(score([3, 0, 4, 0], [3, 3, 3, 4]).total, -70);        // set
assert.equal(score([0, 3, 4, 3], [0, 5, 4, 4]).total, 140);        // nil made
assert.equal(score([0, 3, 4, 3], [1, 4, 4, 4]).total, -59);        // nil failed: +40 -100 +1 bag
assert.equal(score([0, 3, 4, 3], [1, 5, 3, 4]).total, -139);       // nil trick doesn't save partner
assert.deepEqual([score([3, 0, 3, 0], [4, 3, 4, 2], 9).total, score([3, 0, 3, 0], [4, 3, 4, 2], 9).bagsAfter], [-38, 1]);

// The AI's view must not contain anyone else's cards
{
  const s = E.newGame();
  const text = JSON.stringify(E.viewFor(s, 1));
  for (const p of [0, 2, 3]) for (const c of s.hands[p]) assert(!text.includes(`"${c.id}"`));
}

// Illegal actions are rejected
assert.throws(() => E.apply(E.newGame(), { type: "bid", player: 1, bid: 3 }));
assert.throws(() => E.apply(E.newGame(), { type: "bid", player: 0, bid: 14 }));

(async () => {
  const games = Number(process.argv[2]) || 200;
  const wins = [0, 0];
  let hands = 0, longest = 0;
  for (let g = 0; g < games; g++) {
    let s = E.newGame({ firstPlayer: g % 4 });
    while (s.phase !== "gameOver") {
      const player = s.turn;
      if (s.phase === "bid") {
        s = E.apply(s, { type: "bid", player, bid: await AI.chooseBid(E.viewFor(s, player)) });
      } else if (s.phase === "play") {
        s = E.apply(s, { type: "play", player, cardId: (await AI.chooseCard(E.viewFor(s, player))).id });
      } else if (s.phase === "trickEnd") {
        s = E.apply(s, { type: "nextTrick" });
      } else {
        const played = s.history.flatMap((t) => t.plays.map((p) => p.card.id));
        assert.equal(new Set(played).size, 52); // every card played exactly once
        assert.equal(s.tricks.reduce((a, b) => a + b), 13);
        s = E.apply(s, { type: "nextHand" });
      }
    }
    wins[s.winner]++;
    hands += s.handNumber;
    longest = Math.max(longest, s.handNumber);
  }
  console.log(`Rules OK. ${games} games: team 0 won ${wins[0]}, team 1 won ${wins[1]}; ` +
    `avg ${(hands / games).toFixed(1)} hands, longest ${longest}.`);
})();
