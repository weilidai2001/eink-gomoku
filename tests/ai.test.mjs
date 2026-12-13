import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLACK, WHITE, Game, parsePoint, pointName } from '../js/rules.js';
import {
  FIVE, FOUR, NONE, ONE, OPEN_FOUR, OPEN_THREE, OPEN_TWO, THREE, TWO,
  L_43, L_WIN4, chooseMove, dangerAfter, findVCF, levelOf, makeRng, runRequest, shapesAt, threats,
} from '../js/ai.js';
import { HINT_PROFILE, LEVELS } from '../js/levels.js';
import { score } from '../tools/match.mjs';

// A board from rows of text, top row first: X black, O white, . empty.
function boardOf(rows) {
  const size = rows.length;
  const cells = new Int8Array(size * size);
  rows.forEach((row, y) => {
    for (let x = 0; x < size; x++) cells[y * size + x] = row[x] === 'X' ? BLACK : row[x] === 'O' ? WHITE : 0;
  });
  return { cells, size };
}

const p = (name, size = 15) => parsePoint(name, size);
const name = (i, size = 15) => pointName(i, size);

const EMPTY15 = Array(15).fill('...............');
function withRow(y, row, rows = EMPTY15) {
  const out = rows.slice();
  out[y] = row.padEnd(15, '.');
  return out;
}

test('shape of one line', () => {
  const NAMES = ['NONE', 'ONE', 'TWO', 'OPEN_TWO', 'THREE', 'OPEN_THREE', 'FOUR', 'OPEN_FOUR', 'FIVE'];
  const cases = [
    ['...XXXX*.......', FIVE],
    ['...XXX*........', OPEN_FOUR],
    ['..OXXX*........', FOUR],
    ['...XX*X........', OPEN_FOUR],
    ['...X*XX.X......', OPEN_FOUR], // XXXX.X: g8 or the gap both make five
    ['...OX*XX.O.....', FOUR],
    ['....XX*........', OPEN_THREE],
    ['...OXX*........', THREE],
    ['....X*.X.......', OPEN_THREE],
    ['...OX*.X.O.....', THREE],
    ['XX*............', THREE],
    ['.XX*O..........', NONE], // no room for five
    ['....X*.........', OPEN_TWO],
    ['...OX*.........', TWO],
    ['.....*.........', ONE],
    ['X.X*X.X........', OPEN_FOUR],
    ['O..XX*.O.......', OPEN_THREE],
    ['O.XX*.O........', THREE],
  ];
  for (const [row, want] of cases) {
    const { cells, size } = boardOf(withRow(7, row));
    const at = 7 * size + row.indexOf('*');
    const cnt = shapesAt(cells, size, at, BLACK);
    // The other three directions are empty lines: ONE each (NONE near the edge).
    let got = NONE;
    for (let s = FIVE; s > ONE; s--) if (cnt[s]) {
      got = s;
      break;
    }
    if (got === NONE && cnt[ONE] === 4) got = ONE;
    assert.equal(NAMES[got], NAMES[want], row);
  }
});

test('double threats are recognised', () => {
  // j8 makes a four across (g8 h8 i8, blocked at f8) and an open four down (j9 j10 j11).
  const b = boardOf(EMPTY15);
  for (const n of ['g8', 'h8', 'i8', 'j11', 'j10', 'j9']) b.cells[p(n)] = BLACK;
  b.cells[p('f8')] = WHITE;
  assert.equal(levelOf(shapesAt(b.cells, 15, p('j8'), BLACK)), L_WIN4, 'j8: two fours');
  // k8 makes a split four across (g8 h8 i8 _ k8) and an open three down (k9 k10).
  const c = boardOf(EMPTY15);
  for (const n of ['g8', 'h8', 'i8', 'k10', 'k9']) c.cells[p(n)] = BLACK;
  c.cells[p('f8')] = WHITE;
  assert.equal(levelOf(shapesAt(c.cells, 15, p('k8'), BLACK)), L_43, 'k8: a four-three');
});

test('the hint takes a five, stops a five, and makes an open four', () => {
  const rng = makeRng(1);
  // Black to play has four in a row: make five.
  let b = boardOf(withRow(7, '...XXXX........'));
  for (const n of ['a1', 'c1', 'e1']) b.cells[p(n)] = WHITE;
  b.cells[p('o1')] = WHITE;
  let m = chooseMove(b.cells, 15, BLACK, HINT_PROFILE, rng).move;
  assert.ok(['c8', 'h8'].includes(name(m)), 'five: ' + name(m));
  // White to play must stop Black's four.
  m = chooseMove(b.cells, 15, WHITE, HINT_PROFILE, rng).move;
  assert.ok(['c8', 'h8'].includes(name(m)), 'block: ' + name(m));
  // Black has an open three, White has nothing: make the open four.
  b = boardOf(withRow(7, '....XXX........'));
  b.cells[p('a1')] = WHITE;
  b.cells[p('o15')] = WHITE;
  m = chooseMove(b.cells, 15, BLACK, HINT_PROFILE, rng).move;
  assert.equal(levelOf(shapesAt(b.cells, 15, m, BLACK)), L_WIN4, 'open four: ' + name(m));
  // White to play blocks the open three at one end.
  m = chooseMove(b.cells, 15, WHITE, HINT_PROFILE, rng).move;
  assert.ok(['d8', 'h8', 'c8', 'i8'].includes(name(m)), 'block the three: ' + name(m));
});

test('threats() lists five points and open-four points', () => {
  const b = boardOf(withRow(7, '....XXX........'));
  const t = threats(b.cells, 15, BLACK);
  assert.deepEqual(t.five, []);
  assert.deepEqual(t.win4.map((i) => name(i)).sort(), ['d8', 'h8']);
  b.cells[p('h8')] = BLACK;
  assert.deepEqual(threats(b.cells, 15, BLACK).five.map((i) => name(i)).sort(), ['d8', 'i8']);
});

test('dangerAfter sees an open three left alone', () => {
  const b = boardOf(withRow(7, '....XXX........'));
  b.cells[p('a1')] = WHITE;
  b.cells[p('b2')] = WHITE;
  assert.equal(dangerAfter(b.cells, 15, p('o15'), WHITE), 2, 'elsewhere: Black makes an open four');
  assert.equal(dangerAfter(b.cells, 15, p('h8'), WHITE), 0, 'blocked at one end');
  assert.equal(b.cells[p('h8')], 0, 'board put back');
});

test('findVCF: a double four, nothing without a four, and every chain it finds is forced', () => {
  // i8 makes a four across (f8 g8 h8, f8 side blocked) and a four down (i4 i5 i6, blocked below).
  const b = boardOf(EMPTY15);
  for (const n of ['f8', 'g8', 'h8', 'i4', 'i5', 'i6']) b.cells[p(n)] = BLACK;
  b.cells[p('e8')] = WHITE;
  b.cells[p('i3')] = WHITE;
  const m = findVCF(b.cells, 15, BLACK, 3, 3000);
  assert.ok(m >= 0, 'found');
  const empty = boardOf(EMPTY15);
  empty.cells[p('h8')] = BLACK;
  empty.cells[p('h9')] = WHITE;
  assert.equal(findVCF(empty.cells, 15, BLACK, 4, 3000), -1);

  // Random middle games: whenever a chain is found, a defender that blocks every four still loses.
  let found = 0;
  for (let seed = 1; seed <= 200 && found < 12; seed++) {
    const rng = makeRng(seed);
    const g = new Game(15);
    const prof = LEVELS[3].profile;
    for (let k = 0; k < 24 && !g.result; k++) g.play(chooseMove(g.cells, 15, g.turn() === 'b' ? BLACK : WHITE, prof, rng).move);
    if (g.result) continue;
    const me = g.turn() === 'b' ? BLACK : WHITE;
    const opp = me === BLACK ? WHITE : BLACK;
    const first = findVCF(g.cells, 15, me, 4, 3000);
    if (first < 0) continue;
    found++;
    let move = first;
    for (let step = 0; step < 6; step++) {
      assert.ok(move >= 0, 'chain continues, seed ' + seed);
      g.play(move);
      if (g.result) break;
      const blocks = threats(g.cells, 15, me).five;
      assert.ok(blocks.length >= 1, 'each move is a four, seed ' + seed);
      // The defender has no five of its own to make, and blocks.
      assert.equal(threats(g.cells, 15, opp).five.length, 0, 'defender cannot win first, seed ' + seed);
      g.play(blocks[0]);
      if (g.result) break;
      move = findVCF(g.cells, 15, me, 4, 3000);
    }
    assert.equal(g.result && g.result.winner, me === BLACK ? 'b' : 'w', 'chain wins, seed ' + seed);
  }
  assert.ok(found >= 3, 'found some chains to check: ' + found);
});

test('every level plays legal moves on every board size, the same way for the same seed', () => {
  for (const size of [9, 13, 15]) {
    for (const l of LEVELS) {
      const g = new Game(size);
      const rng = makeRng(l.level * 31 + size);
      while (!g.result && g.moves.length < 60) {
        const m = runRequest({ kind: 'move', size, moves: g.moves, level: l.level, seed: Math.floor(rng() * 1e9) });
        assert.ok(g.play(m), `level ${l.level} size ${size} move ${m}`);
      }
      const again = Game.from(size, []);
      const rng2 = makeRng(l.level * 31 + size);
      while (again.moves.length < g.moves.length) {
        again.play(runRequest({ kind: 'move', size, moves: again.moves, level: l.level, seed: Math.floor(rng2() * 1e9) }));
      }
      assert.deepEqual(again.moves, g.moves, 'replays exactly');
    }
  }
  assert.equal(runRequest({ kind: 'hint', size: 9, moves: [0, 9, 1, 10, 2, 11, 3, 12, 4] }), -1, 'no move after a five');
});

test('the levels form a ladder', () => {
  const top = score(LEVELS[9].profile, LEVELS[0].profile, 20, 5).score;
  assert.ok(top >= 0.95, 'level 10 v level 1: ' + top);
  const mid = score(LEVELS[4].profile, LEVELS[0].profile, 20, 6).score;
  assert.ok(mid >= 0.75, 'level 5 v level 1: ' + mid);
  const hi = score(LEVELS[9].profile, LEVELS[5].profile, 20, 7).score;
  assert.ok(hi >= 0.65, 'level 10 v level 6: ' + hi);
});

test('the top level is not flawless: the hint beats it most of the time', () => {
  const r = score(HINT_PROFILE, LEVELS[9].profile, 20, 9).score;
  assert.ok(r >= 0.6, 'hint v level 10: ' + r);
});
