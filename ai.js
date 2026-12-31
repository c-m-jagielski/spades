/*
 * >>> YOUR AI GOES HERE <<<
 *
 * The game calls these two functions for West (1), North (2, your partner) and
 * East (3). chooseCard is still a stub that picks at random.
 *
 * Both receive a `view`: only what that seat could legitimately see.
 *
 *   me, partner     seat numbers 0..3 (0 = human). Team = seat % 2.
 *   hand            your remaining cards: [{ id: "AS", suit: "S", rank: 14 }, ...]
 *                   suit is S H C D, rank is 2..14 (J=11 Q=12 K=13 A=14)
 *   legal           the subset of hand you may play now (empty while bidding)
 *   trick           cards on the table, in order: [{ player, card }, ...]
 *   ledSuit         suit led this trick, or null if you are leading
 *   winningPlayer   seat currently winning the trick, or null
 *   spadesBroken    true once any spade has been played this hand
 *   bids            by seat; null = hasn't bid yet, 0 = nil
 *   tricks          tricks taken this hand, by seat
 *   history         finished tricks this hand: [{ plays: [{ player, card }], winner }]
 *                   (use it for card counting and spotting who is void in a suit)
 *   scores, bags    by team: [team 0, team 1]
 *   target          score needed to win
 *
 * Either function may return a Promise, so you can move heavy work (e.g. Monte
 * Carlo) into a Web Worker later without changing the UI.
 *
 * SpadesEngine is available here too: makeDeck(), legalCards(), trickWinner()...
 *
 * If you return something illegal or throw, the game logs it to the console, shows
 * a warning, and substitutes a random legal move so you can keep playing.
 */
globalThis.SpadesAI = (() => {
  "use strict";

  const pickRandom = (items) => items[Math.floor(Math.random() * items.length)];

  // Return an integer 0..13 (0 = nil).
  function chooseBid(view) {
    const spades = view.hand.filter((c) => c.suit === "S");

    // Nil: nothing above a jack, and at most two spades, both 8 or lower.
    if (
      view.hand.every((c) => c.rank <= 11) &&
      spades.length <= 2 &&
      spades.every((c) => c.rank <= 8)
    ) return 0;

    // Keep track of how many tricks we expect to take.
    let mybid = 0;

    // For each card in hand, add to mybid based on rank and suit.
    for (const card of view.hand) {
      if (card.suit === "S") {
        // Spades are worth more.
        if (card.rank >= 11) mybid += 0.9; // J, Q, K, A
        else if (card.rank >= 9) mybid += 0.5; // 9, 10
        else if (card.rank >= 6) mybid += 0.2; // 6, 7, 8
      } else if (card.rank === 14) {
        mybid += 0.9;
      } else if (card.rank === 13) {
        // A lone king has to be played the first time its suit is led.
        const alone = view.hand.filter((c) => c.suit === card.suit).length === 1;
        mybid += alone ? 0.3 : 0.5;
      }
    }

    // Long spades: each one past the third can win late, even a low one.
    mybid += 0.3 * Math.max(0, spades.length - 3);

    // Never return 0 here: that would be an accidental nil.
    return Math.max(1, Math.round(mybid));
  }

  // Return one of the cards in view.legal.
  function chooseCard(view) {
    // Have I met my bid?

    // Has my partner met their bid?

    // Am I nill?

    // Is my partner nill?

    // Am I leading?

    // Are either of my opponents nill AND they are currently winning the trick? If so, play low to set them.

    // If I'm nill, play low to avoid taking tricks.

    // If my partner is nill, play high to try and take tricks for them.

    // Else; If either of us has met our bid, play low to avoid taking extra tricks.

    // Else I need more tricks to meet my bid, so play high to try to win.

    // Last resort, pick random.
    return pickRandom(view.legal);
  }

  return { chooseBid, chooseCard };
})();

if (typeof module !== "undefined") module.exports = globalThis.SpadesAI;
