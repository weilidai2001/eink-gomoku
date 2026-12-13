// Plays the simulated players (tools/players.mjs) against every level and prints each player's
// score: 1 for a win, 0.5 for a draw, as a percentage. Colours alternate, so each side is Black
// (and moves first) in half the games.
//
//   node tools/calibrate.mjs                 every level, 2 seeds x 40 games, 15-line board
//   node tools/calibrate.mjs --games 20 --size 13 --players kid5,kid8
//   node tools/calibrate.mjs --ladder        each level against the one below
import { score } from './match.mjs';
import { PLAYERS } from './players.mjs';
import { LEVELS } from '../js/levels.js';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const games = Number(opt('games', 40));
const seeds = Number(opt('seeds', 2));
const size = Number(opt('size', 15));
const who = opt('players', Object.keys(PLAYERS).join(',')).split(',');
const started = Date.now();

const pct = (x) => (Math.round(x * 100) + '%').padStart(5);

if (args.includes('--ladder')) {
  console.log(`Each level against the one below, ${seeds} x ${games} games, ${size} lines`);
  for (let n = 1; n < LEVELS.length; n++) {
    let s = 0;
    for (let seed = 1; seed <= seeds; seed++) s += score(LEVELS[n].profile, LEVELS[n - 1].profile, games, seed, size).score;
    console.log(`L${n + 1} v L${n}: ${pct(s / seeds)}`);
  }
} else {
  console.log(`Player's score against each level, ${seeds} x ${games} games, ${size} lines (mean game length in moves)`);
  console.log('       ' + LEVELS.map((l) => ('L' + l.level).padStart(5)).join(' '));
  for (const name of who) {
    const row = [];
    const len = [];
    for (const l of LEVELS) {
      let s = 0;
      let plies = 0;
      for (let seed = 1; seed <= seeds; seed++) {
        const r = score(PLAYERS[name], l.profile, games, seed, size);
        s += r.score;
        plies += r.plies;
      }
      row.push(pct(s / seeds));
      len.push(String(Math.round(plies / seeds)).padStart(5));
    }
    console.log(name.padEnd(6) + ' ' + row.join(' '));
    console.log(''.padEnd(6) + ' ' + len.join(' '));
  }
}
console.log(`(${((Date.now() - started) / 1000).toFixed(0)} s)`);
