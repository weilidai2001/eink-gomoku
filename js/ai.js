// The computer players' brains.
//
// A strong gomoku engine is easy to write and no fun for a child: freestyle gomoku is a win for
// the first player, and a program that searches chains of threats finds wins no person sees. So
// like the chess friends this app comes from, every level here is a configurable *player*, not a
// weakened engine (levels.js holds them as data):
//
// - Shapes. Every empty point is rated by what a stone there would make, in each of the four
//   directions, for each side: a five, an open four (two ways to make five), a four, an open
//   three (can become an open four), and so on down to a lone stone. A table of all 6561 ways
//   the eight neighbours along a line can look makes this a few table look-ups per point.
// - Perception. Each move a player *notices* its own five, the other side's four, open threes,
//   double threats and so on only with the chances in its profile. What it does not notice does
//   not count, so a beginner level really does miss your four, the way a child does.
// - Blunders and noise: now and then a move near the stones at random, and a little randomness
//   in every rating, so games differ.
// - The top levels add a little reading: a hunt for a chain of fours that wins (VCF, "victory by
//   continuous fours"), and a check that the move does not hand the other side a win in one or
//   two. Even the top level reads only a few moves, misses some threes and makes the odd slip,
//   which is roughly how a good adult club player who has not studied the game plays.
//
// Everything is plain data in and out (runRequest), so it runs the same in a Web Worker, on the
// main thread, and in Node for the tests and the calibration tools.

import { BLACK, WHITE, EMPTY, Game, fiveThrough, stoneOf } from './rules.js';
import { profileFor, HINT_PROFILE } from './levels.js';

// ---- line shapes ------------------------------------------------------------------------

export const NONE = 0;
export const ONE = 1;
export const TWO = 2;
export const OPEN_TWO = 3;
export const THREE = 4;
export const OPEN_THREE = 5;
export const FOUR = 6;
export const OPEN_FOUR = 7;
export const FIVE = 8;

const OFFS = [-4, -3, -2, -1, 1, 2, 3, 4];
const POW3 = [1, 3, 9, 27, 81, 243, 729, 2187];
const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

function popcount(x) {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
}

let SHAPE = null;

// SHAPE[code] is the shape a stone makes along one line, where `code` describes the eight
// points around it (four each side) in base 3: 0 empty, 1 own stone, 2 the other side's stone
// or the edge of the board. Only windows of five that include the new stone count.
//
// Five: five own stones in a window. Four: one empty point would make five; open four: two or
// more would. Below that a shape is defined by what one more stone can make: an open three can
// become an open four, a three a four, an open two an open three, a two a three. Working from
// the fullest lines to the emptiest, each of those is one look-up.
function shapeTable() {
  if (SHAPE) return SHAPE;
  const n = 6561;
  const shape = new Uint8Array(n);
  const mine = new Uint16Array(n);
  const blocked = new Uint16Array(n);
  const buckets = [[], [], [], [], [], [], [], [], []];
  for (let code = 0; code < n; code++) {
    let c = code;
    let M = 1 << 4;
    let B = 0;
    let empties = 0;
    for (let k = 0; k < 8; k++) {
      const v = c % 3;
      c = (c - v) / 3;
      const bit = 1 << (k < 4 ? k : k + 1);
      if (v === 1) M |= bit;
      else if (v === 2) B |= bit;
      else empties++;
    }
    mine[code] = M;
    blocked[code] = B;
    buckets[empties].push(code);
  }
  const DEMOTE = [NONE, ONE, ONE, ONE, TWO, OPEN_TWO, THREE, OPEN_THREE, FOUR];
  for (let e = 0; e <= 8; e++) {
    for (const code of buckets[e]) {
      const M = mine[code];
      const B = blocked[code];
      let five = false;
      let wins = 0;
      for (let s = 0; s <= 4; s++) {
        const W = 31 << s;
        if (B & W) continue;
        const m = M & W;
        if (m === W) five = true;
        else if (popcount(m) === 4) wins |= W & ~M;
      }
      let sh;
      if (five) sh = FIVE;
      else if (wins) sh = popcount(wins) >= 2 ? OPEN_FOUR : FOUR;
      else {
        sh = NONE;
        let c = code;
        for (let k = 0; k < 8; k++) {
          const v = c % 3;
          c = (c - v) / 3;
          if (v !== 0) continue;
          const d = DEMOTE[shape[code + POW3[k]]];
          if (d > sh) sh = d;
        }
      }
      shape[code] = sh;
    }
  }
  SHAPE = shape;
  return shape;
}

/** How many lines of each shape (NONE .. FIVE) a stone of `stone` on empty point i would make. */
export function shapesAt(cells, size, i, stone, out) {
  const table = shapeTable();
  const cnt = out || new Int8Array(9);
  cnt.fill(0);
  const x = i % size;
  const y = (i - x) / size;
  for (let d = 0; d < 4; d++) {
    const dx = DIRS[d][0];
    const dy = DIRS[d][1];
    let code = 0;
    for (let k = 0; k < 8; k++) {
      const xx = x + dx * OFFS[k];
      const yy = y + dy * OFFS[k];
      let v;
      if (xx < 0 || yy < 0 || xx >= size || yy >= size) v = 2;
      else {
        const s = cells[yy * size + xx];
        v = s === EMPTY ? 0 : s === stone ? 1 : 2;
      }
      code += v * POW3[k];
    }
    cnt[table[code]]++;
  }
  return cnt;
}

// What a point means for one side, from the shapes it would make.
export const L_NONE = 0;
export const L_BUILD = 1; // a three or an open two
export const L_OPEN3 = 2; // an open three: next it can be an open four
export const L_FOUR = 3; // a four: must be answered
export const L_33 = 4; // two open threes at once
export const L_43 = 5; // a four and an open three at once
export const L_WIN4 = 6; // an open four or two fours: cannot be stopped
export const L_FIVE = 7;

export function levelOf(cnt) {
  if (cnt[FIVE]) return L_FIVE;
  if (cnt[OPEN_FOUR] || cnt[FOUR] >= 2) return L_WIN4;
  if (cnt[FOUR] && cnt[OPEN_THREE]) return L_43;
  if (cnt[OPEN_THREE] >= 2) return L_33;
  if (cnt[FOUR]) return L_FOUR;
  if (cnt[OPEN_THREE]) return L_OPEN3;
  if (cnt[THREE] || cnt[OPEN_TWO]) return L_BUILD;
  return L_NONE;
}

// The ordinary value of a point: what it builds, short of a winning threat.
function buildValue(cnt) {
  let v = cnt[FOUR] * 1200 + cnt[OPEN_THREE] * 900 + cnt[THREE] * 120 + cnt[OPEN_TWO] * 100 + cnt[TWO] * 20 + cnt[ONE] * 4;
  if (cnt[OPEN_TWO] >= 2) v += 250;
  if (cnt[OPEN_THREE] && cnt[OPEN_TWO]) v += 400;
  return v;
}

// ---- the board as the brains see it -------------------------------------------------------

/** Empty points within `reach` of a stone (the centre on an empty board). */
export function candidates(cells, size, reach) {
  const r = reach || 2;
  const mark = new Uint8Array(cells.length);
  let any = false;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === EMPTY) continue;
    any = true;
    const x = i % size;
    const y = (i - x) / size;
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= size) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= size) continue;
        mark[yy * size + xx] = 1;
      }
    }
  }
  const out = [];
  if (!any) {
    out.push(((size - 1) / 2) * size + (size - 1) / 2);
    return out;
  }
  for (let i = 0; i < cells.length; i++) if (mark[i] && cells[i] === EMPTY) out.push(i);
  return out;
}

const scratch = new Int8Array(9);

/** Points where `stone` would make five, and points where it would make an open four (or two fours). */
export function threats(cells, size, stone) {
  const five = [];
  const win4 = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== EMPTY) continue;
    const lv = levelOf(shapesAt(cells, size, i, stone, scratch));
    if (lv === L_FIVE) five.push(i);
    else if (lv === L_WIN4) win4.push(i);
  }
  return { five, win4 };
}

function hasFivePoint(cells, size, stone, list) {
  for (const i of list) if (cells[i] === EMPTY && shapesAt(cells, size, i, stone, scratch)[FIVE]) return true;
  return false;
}

function fivePoints(cells, size, stone, list) {
  const out = [];
  for (const i of list) if (cells[i] === EMPTY && shapesAt(cells, size, i, stone, scratch)[FIVE]) out.push(i);
  return out;
}

// ---- reading ahead --------------------------------------------------------------------------

/**
 * A chain of fours that wins for `stone`, at most `depth` fours long: the first move, or -1.
 * Each four leaves the other side one reply (block the five), so the chain is forced. A chain
 * stops if a block gives the other side a four of its own. `budget` caps the positions read.
 */
export function findVCF(cells, size, stone, depth, budget) {
  const opp = stone === BLACK ? WHITE : BLACK;
  const state = { left: budget || 3000 };
  const near = candidates(cells, size, 4);
  if (hasFivePoint(cells, size, opp, near)) {
    // The other side already has a four: only an immediate five is safe.
    const mine = fivePoints(cells, size, stone, near);
    return mine.length ? mine[0] : -1;
  }
  return vcfSearch(cells, size, stone, opp, depth, state);
}

function vcfSearch(cells, size, stone, opp, depth, state) {
  if (depth <= 0 || state.left <= 0) return -1;
  state.left--;
  const cnt = new Int8Array(9);
  const fours = [];
  const near = candidates(cells, size, 2);
  for (const i of near) {
    shapesAt(cells, size, i, stone, cnt);
    if (cnt[FIVE]) return i;
    const lv = levelOf(cnt);
    if (lv === L_WIN4) return i;
    if (cnt[FOUR]) fours.push({ i, lv, build: buildValue(cnt) });
  }
  // Fours that also make an open three first: they are the likeliest to win.
  fours.sort((a, b) => b.lv - a.lv || b.build - a.build);
  for (const f of fours) {
    cells[f.i] = stone;
    const blocks = fivePoints(cells, size, stone, candidates(cells, size, 4));
    let win = false;
    if (blocks.length >= 2) win = true;
    else if (blocks.length === 1) {
      const b = blocks[0];
      cells[b] = opp;
      // The block must not give the other side a five of its own to make.
      const theirs = hasFivePoint(cells, size, opp, candidates(cells, size, 4));
      if (!theirs && vcfSearch(cells, size, stone, opp, depth - 1, state) >= 0) win = true;
      cells[b] = EMPTY;
    }
    cells[f.i] = EMPTY;
    if (win) return f.i;
    if (state.left <= 0) break;
  }
  return -1;
}

/**
 * How bad it is for `stone` to play point i, judged one reply ahead: 3 the other side then
 * makes five, 2 it makes an open four (or two fours) that cannot be stopped, 1 it makes a
 * four-three, 0 none of those (or our own move makes a four, which the other side must answer).
 */
export function dangerAfter(cells, size, i, stone) {
  const opp = stone === BLACK ? WHITE : BLACK;
  cells[i] = stone;
  let danger = 0;
  const near = candidates(cells, size, 4);
  if (fiveThrough(cells, size, i)) danger = 0;
  else {
    const oppFive = hasFivePoint(cells, size, opp, near);
    const ourFour = hasFivePoint(cells, size, stone, near);
    if (oppFive) danger = 3;
    else if (!ourFour) {
      const cnt = new Int8Array(9);
      for (const j of near) {
        const lv = levelOf(shapesAt(cells, size, j, opp, cnt));
        if (lv === L_WIN4 || lv === L_FIVE) {
          danger = 2;
          break;
        }
        if (lv === L_43 && danger < 1) danger = 1;
      }
    }
  }
  cells[i] = EMPTY;
  return danger;
}

// ---- choosing a move ---------------------------------------------------------------------

/** A small seeded random number generator (mulberry32), so games can be replayed exactly. */
export function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Tiers: a winning threat outranks anything ordinary, and the order between tiers is the order
// a careful player follows (make five; stop a five; make an open four; ...).
const TIER = {
  myFive: 1e9,
  blockFive: 5e8,
  myWin4: 1e8,
  my43: 5e7,
  blockWin4: 1e7,
  block43: 5e6,
  my33: 1e6,
  block33: 5e5,
};

/**
 * Choose a move for the side to move. `cells` is the board (it is changed while thinking and put
 * back), `stone` the side to move, `p` a profile from levels.js, `rng` a random source.
 * Returns { move, why } where `why` names the reason, for the tests and the calibration tools.
 */
export function chooseMove(cells, size, stone, p, rng) {
  const opp = stone === BLACK ? WHITE : BLACK;
  const stones = cells.length - countEmpty(cells);

  // Opening: the centre, or near it for the youngest levels.
  if (stones === 0) {
    const c = (size - 1) / 2;
    const r = p.openingSpread || 0;
    const x = c + Math.round((rng() * 2 - 1) * r);
    const y = c + Math.round((rng() * 2 - 1) * r);
    return { move: y * size + x, why: 'opening' };
  }

  const list = candidates(cells, size, 2);
  const mine = new Int8Array(9);
  const theirs = new Int8Array(9);
  const info = list.map((i) => {
    shapesAt(cells, size, i, stone, mine);
    shapesAt(cells, size, i, opp, theirs);
    return { i, la: levelOf(mine), lb: levelOf(theirs), a: buildValue(mine), b: buildValue(theirs), dist: nearest(cells, size, i) };
  });

  // What this player notices this move.
  const see = {
    win: rng() < p.win,
    block4: rng() < p.block4,
    block3: rng() < p.block3,
    combo: rng() < p.combo,
    comboDef: rng() < p.comboDef,
    attack: rng() < p.attack,
  };

  const fives = info.filter((m) => m.la === L_FIVE);
  if (see.win && fives.length) return { move: pick(fives, rng).i, why: 'five' };

  const oppFives = info.filter((m) => m.lb === L_FIVE);
  if (see.block4 && oppFives.length) {
    oppFives.sort((x, y) => y.a - x.a);
    return { move: oppFives[0].i, why: 'block-four' };
  }

  if (rng() < p.blunder) {
    const near = info.filter((m) => m.dist <= (p.blunderReach || 2));
    return { move: pick(near.length ? near : info, rng).i, why: 'blunder' };
  }

  if (p.vcf > 0 && !oppFives.length) {
    const v = findVCF(cells, size, stone, p.vcf, p.vcfBudget || 2000);
    if (v >= 0) return { move: v, why: 'vcf' };
  }

  // Rate every point by what this player noticed, with some noise.
  const defW = p.defense === undefined ? 1 : p.defense;
  for (const m of info) {
    let s = 0;
    // own shapes
    if (m.la === L_FIVE) s += see.win ? TIER.myFive : see.attack ? 5000 : m.a * 0.25;
    else if (m.la === L_WIN4) s += see.combo ? TIER.myWin4 : see.attack ? m.a : m.a * 0.25;
    else if (m.la === L_43) s += see.combo ? TIER.my43 : see.attack ? m.a : m.a * 0.25;
    else if (m.la === L_33) s += see.combo ? TIER.my33 : see.attack ? m.a : m.a * 0.25;
    else s += see.attack ? m.a : m.a * 0.25;
    // the other side's shapes: what a stone here would take away from them
    if (m.lb === L_FIVE) s += see.block4 ? TIER.blockFive : see.block3 ? 3000 : 0;
    else if (m.lb === L_WIN4) s += see.block3 ? TIER.blockWin4 : m.b * 0.2 * defW;
    else if (m.lb === L_43) s += see.comboDef ? TIER.block43 : see.block3 ? m.b * defW : m.b * 0.2 * defW;
    else if (m.lb === L_33) s += see.comboDef ? TIER.block33 : see.block3 ? m.b * defW : m.b * 0.2 * defW;
    else s += (see.block3 ? 0.8 : 0.2) * m.b * defW;
    // a slight pull towards the stones already played
    s += 6 / (1 + m.dist);
    m.score = s * Math.exp((p.noise || 0) * gauss(rng)) + rng();
  }
  info.sort((x, y) => y.score - x.score);

  // The careful levels check their best few moves for an answer that wins.
  if (p.safety > 0) {
    const k = Math.min(p.safety, info.length);
    let best = null;
    let bestDanger = 99;
    for (let n = 0; n < k; n++) {
      const m = info[n];
      if (m.la === L_FIVE) return { move: m.i, why: 'five' };
      let danger = dangerAfter(cells, size, m.i, stone);
      if (danger === 0 && p.oppVcf > 0) {
        cells[m.i] = stone;
        const ours = hasFivePoint(cells, size, stone, candidates(cells, size, 4));
        if (!ours && findVCF(cells, size, opp, p.oppVcf, p.vcfBudget || 2000) >= 0) danger = 1;
        cells[m.i] = EMPTY;
      }
      if (danger < bestDanger) {
        best = m;
        bestDanger = danger;
      }
      if (danger === 0) break;
    }
    if (best) return { move: best.i, why: bestDanger ? 'least-bad' : whyOf(best, see) };
  }
  return { move: info[0].i, why: whyOf(info[0], see) };
}

function whyOf(m, see) {
  if (m.la === L_FIVE && see.win) return 'five';
  if (m.lb === L_FIVE && see.block4) return 'block-four';
  if (m.la === L_WIN4 && see.combo) return 'open-four';
  if (m.la === L_43 && see.combo) return 'four-three';
  if (m.lb === L_WIN4 && see.block3) return 'block-three';
  if (m.lb >= L_33 && see.comboDef) return 'block-double';
  if (m.la === L_33 && see.combo) return 'three-three';
  return 'shape';
}

function pick(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

function countEmpty(cells) {
  let n = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] === EMPTY) n++;
  return n;
}

// Distance (in moves of a king) from point i to the nearest stone.
function nearest(cells, size, i) {
  const x = i % size;
  const y = (i - x) / size;
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= size) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const xx = x + dx;
        if (xx < 0 || xx >= size) continue;
        if (cells[yy * size + xx] !== EMPTY) return r;
      }
    }
  }
  return 5;
}

// ---- requests from the app ------------------------------------------------------------------

/**
 * req: { kind: 'move' | 'hint', size, moves: [point...], level?: 1..10, profile?, seed? }
 * Returns the point to play, or -1 if there is none.
 */
export function runRequest(req) {
  const game = Game.from(req.size, req.moves);
  if (game.result) return -1;
  const stone = stoneOf(game.turn());
  const p = req.kind === 'hint' ? HINT_PROFILE : req.profile || profileFor(req.level);
  const rng = makeRng(req.seed === undefined ? Date.now() : req.seed);
  return chooseMove(game.cells, game.size, stone, p, rng).move;
}
