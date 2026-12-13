import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, fiveThrough, parsePoint, pointName, starPoints } from '../js/rules.js';

const at = (size, name) => parsePoint(name, size);

// Play Black's stones (and White's somewhere harmless) in order: b1 w1 b2 w2 ...
function playLine(size, blacks, whites) {
  const g = new Game(size);
  for (let k = 0; k < blacks.length; k++) {
    assert.ok(g.play(at(size, blacks[k])), 'black ' + blacks[k]);
    if (g.result) break;
    if (k < whites.length) assert.ok(g.play(at(size, whites[k])), 'white ' + whites[k]);
  }
  return g;
}

test('point names follow renju notation', () => {
  assert.equal(pointName(at(15, 'h8'), 15), 'h8');
  assert.equal(at(15, 'a15'), 0);
  assert.equal(at(15, 'o1'), 15 * 15 - 1);
  assert.equal(at(15, 'p1'), -1);
  assert.equal(at(9, 'j1'), -1);
  assert.equal(at(9, 'e5'), 40);
  assert.deepEqual(starPoints(15).map((i) => pointName(i, 15)).sort(), ['d12', 'd4', 'h8', 'l12', 'l4']);
});

test('five in a row wins in every direction', () => {
  const lines = [
    ['d8', 'e8', 'f8', 'g8', 'h8'],
    ['h4', 'h5', 'h6', 'h7', 'h8'],
    ['d4', 'e5', 'f6', 'g7', 'h8'],
    ['d12', 'e11', 'f10', 'g9', 'h8'],
  ];
  const whites = ['a1', 'a3', 'a5', 'a7'];
  for (const line of lines) {
    for (const order of [line, line.slice().reverse(), [line[0], line[4], line[2], line[1], line[3]]]) {
      const g = playLine(15, order, whites);
      assert.equal(g.result && g.result.winner, 'b', order.join(' '));
      assert.deepEqual(g.result.line.map((i) => pointName(i, 15)).sort(), line.slice().sort());
    }
  }
});

test('four is not enough; six or more also wins (freestyle)', () => {
  const g = playLine(15, ['a8', 'b8', 'c8', 'd8'], ['a1', 'a2', 'a3']);
  assert.equal(g.result, null);
  // b c d e _ g, then f joins them into six
  const six = playLine(15, ['b8', 'c8', 'd8', 'e8', 'g8', 'f8'], ['a1', 'c1', 'e1', 'g1', 'i1']);
  assert.equal(six.result && six.result.winner, 'b');
  assert.equal(six.result.line.length, 6);
});

test('White can win too, and nothing can be played after a win', () => {
  const g = playLine(15, ['a1', 'a3', 'a5', 'a7', 'a9'], ['h4', 'h5', 'h6', 'h7', 'h8']);
  // Black's a9 is played first, then White's h8 makes five.
  assert.equal(g.result.winner, 'w');
  assert.equal(g.play(at(15, 'o15')), false);
  assert.equal(g.moves.length, 10);
});

test('occupied points and points off the board are refused; undo clears a win', () => {
  const g = new Game(9);
  assert.ok(g.play(40));
  assert.equal(g.play(40), false);
  assert.equal(g.play(81), false);
  assert.equal(g.play(-1), false);
  assert.equal(g.turn(), 'w');
  const w = playLine(9, ['a1', 'b1', 'c1', 'd1', 'e1'], ['a9', 'b9', 'c9', 'd9']);
  assert.equal(w.result.winner, 'b');
  w.undo();
  assert.equal(w.result, null);
  assert.equal(w.turn(), 'b');
});

test('a full board with no five is a draw', () => {
  // Rows shifted by two make runs of at most two in every direction.
  const size = 9;
  const colour = (x, y) => ((x + 2 * y) % 4 < 2 ? 'b' : 'w');
  const blacks = [];
  const whites = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) (colour(x, y) === 'b' ? blacks : whites).push(y * size + x);
  // Black moves first, so needs one stone more: swap the colours if the pattern has it the other way.
  const [b, w] = blacks.length > whites.length ? [blacks, whites] : [whites, blacks];
  assert.equal(b.length, w.length + 1);
  const g = new Game(size);
  for (let k = 0; k < b.length; k++) {
    assert.ok(g.play(b[k]));
    if (k < w.length) assert.ok(g.play(w[k]));
  }
  assert.deepEqual(g.result, { winner: null, reason: 'full' });
  for (let i = 0; i < size * size; i++) assert.equal(fiveThrough(g.cells, size, i), null);
});

test('Game.from replays a saved game and stops at a bad move', () => {
  const g = Game.from(15, [112, 113, 112, 114]);
  assert.deepEqual(g.moves, [112, 113]);
  assert.equal(new Game(10).size, 15, 'unknown sizes fall back to 15');
});
