// Gomoku (五子棋, wuziqi) rules: a square board of 9, 13 or 15 lines, Black moves first, players
// take turns putting one stone on an empty point, and five or more stones in a row (across, down
// or diagonally) wins. A full board with no five is a draw. This is "freestyle" gomoku, the way
// it is played casually in China and Japan: six or more in a row also wins.
//
// Points are numbered 0 .. size*size-1, row by row from the top-left. Their names follow renju
// notation: columns a, b, c ... from the left (i included), rows 1, 2, 3 ... from the bottom, so
// the centre of a 15-line board is h8.

export const SIZES = [9, 13, 15];
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
const LETTERS = 'abcdefghijklmnopqrs';

/** 'b' or 'w': whose turn it is after n moves. */
export const turnAt = (n) => (n % 2 === 0 ? 'b' : 'w');
export const other = (c) => (c === 'b' ? 'w' : 'b');
export const stoneOf = (c) => (c === 'b' ? BLACK : WHITE);
export const colorOfStone = (s) => (s === BLACK ? 'b' : s === WHITE ? 'w' : null);
export const NAME = { b: 'Black', w: 'White' };

export function pointName(i, size) {
  return LETTERS[i % size] + (size - Math.floor(i / size));
}

/** The point called `name` ("h8"), or -1. */
export function parsePoint(name, size) {
  const m = /^([a-s])(\d{1,2})$/.exec(String(name));
  if (!m) return -1;
  const x = LETTERS.indexOf(m[1]);
  const row = Number(m[2]);
  if (x >= size || row < 1 || row > size) return -1;
  return (size - row) * size + x;
}

/** The star points drawn on the board, like a go board's. */
export function starPoints(size) {
  const c = (size - 1) / 2;
  const e = size >= 13 ? 3 : 2;
  const pts = [
    [c, c],
    [e, e],
    [size - 1 - e, e],
    [e, size - 1 - e],
    [size - 1 - e, size - 1 - e],
  ];
  return pts.map(([x, y]) => y * size + x);
}

const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

/** The whole row of same-coloured stones through `i` that makes five or more, or null. */
export function fiveThrough(cells, size, i) {
  const s = cells[i];
  if (!s) return null;
  const x0 = i % size;
  const y0 = Math.floor(i / size);
  for (const [dx, dy] of DIRS) {
    const line = [i];
    for (const sign of [-1, 1]) {
      let x = x0 + sign * dx;
      let y = y0 + sign * dy;
      while (x >= 0 && y >= 0 && x < size && y < size && cells[y * size + x] === s) {
        if (sign < 0) line.unshift(y * size + x);
        else line.push(y * size + x);
        x += sign * dx;
        y += sign * dy;
      }
    }
    if (line.length >= 5) return line;
  }
  return null;
}

export class Game {
  constructor(size) {
    this.size = SIZES.indexOf(size) >= 0 ? size : 15;
    this.cells = new Int8Array(this.size * this.size);
    this.moves = [];
    this.result = null; // { winner: 'b' | 'w' | null, reason: 'five' | 'full' | 'resign', line? }
  }

  turn() {
    return turnAt(this.moves.length);
  }

  get(i) {
    return colorOfStone(this.cells[i]);
  }

  canPlay(i) {
    return !this.result && Number.isInteger(i) && i >= 0 && i < this.cells.length && this.cells[i] === EMPTY;
  }

  /** Put the next stone on point i. Returns false (and changes nothing) if that is not allowed. */
  play(i) {
    if (!this.canPlay(i)) return false;
    const c = this.turn();
    this.cells[i] = stoneOf(c);
    this.moves.push(i);
    const line = fiveThrough(this.cells, this.size, i);
    if (line) this.result = { winner: c, reason: 'five', line };
    else if (this.moves.length === this.cells.length) this.result = { winner: null, reason: 'full' };
    return true;
  }

  undo() {
    if (!this.moves.length) return false;
    const i = this.moves.pop();
    this.cells[i] = EMPTY;
    this.result = null;
    return true;
  }

  resign(loser) {
    if (this.result) return false;
    this.result = { winner: other(loser), reason: 'resign', loser };
    return true;
  }

  /** A game on a `size` board after `moves` (stopping at the first one that is not allowed). */
  static from(size, moves) {
    const g = new Game(size);
    for (const i of moves || []) if (!g.play(i)) break;
    return g;
  }
}
