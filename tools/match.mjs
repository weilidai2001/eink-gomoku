// Plays games between two profiles: the shared loop for the calibration tools.
import { Game, stoneOf } from '../js/rules.js';
import { chooseMove, makeRng } from '../js/ai.js';

/** One game. `black` and `white` are profiles. Returns 'b', 'w' or null (draw). */
export function playGame(black, white, seed, size) {
  const game = new Game(size || 15);
  const rng = makeRng(seed);
  while (!game.result) {
    const c = game.turn();
    const p = c === 'b' ? black : white;
    const { move } = chooseMove(game.cells, game.size, stoneOf(c), p, rng);
    if (!game.play(move)) throw new Error('illegal move ' + move);
  }
  return { winner: game.result.winner, moves: game.moves.length };
}

/** `games` games between a and b, colours alternating (a is Black in the even ones). a's score 0..1. */
export function score(a, b, games, seed, size) {
  let pts = 0;
  let plies = 0;
  for (let g = 0; g < games; g++) {
    const aBlack = g % 2 === 0;
    const r = playGame(aBlack ? a : b, aBlack ? b : a, seed * 100003 + g * 7919 + 1, size);
    plies += r.moves;
    if (!r.winner) pts += 0.5;
    else if ((r.winner === 'b') === aBlack) pts += 1;
  }
  return { score: pts / games, plies: plies / games };
}
