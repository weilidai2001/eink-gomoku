// Two sessions playing whole games over a simulated relay that drops, repeats and reorders
// messages. Both sides must end with the same stones and the same result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askRematch, askUndo, info, newGame, playMove, position, resign } from '../js/match.js';
import { Session } from '../js/session.js';
import { parsePoint } from '../js/rules.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function world(seed, opts) {
  const o = Object.assign({ drop: 0.25, dup: 0.2, delay: 400, host: 'b', size: 15 }, opts);
  const rand = rng(seed);
  let now = 0;
  const queue = [];
  const players = {};
  const clock = () => now;
  const sendFrom = (from) => (msg) => {
    const to = from === 'h' ? 'g' : 'h';
    const copies = rand() < o.dup ? 2 : 1;
    for (let k = 0; k < copies; k++) {
      if (rand() < o.drop) continue;
      queue.push({ at: now + Math.floor(rand() * o.delay), to, msg: JSON.parse(JSON.stringify(msg)) });
    }
  };
  players.h = new Session({ role: 'h', game: newGame(1, o.host, o.size), send: sendFrom('h'), now: clock });
  players.g = new Session({ role: 'g', game: newGame(0, 'b', 15), send: sendFrom('g'), now: clock });
  // What the app does when a relay connects.
  players.h.push();
  players.g.tick();

  function step(ms) {
    now += ms;
    queue.sort((a, b) => a.at - b.at);
    while (queue.length && queue[0].at <= now) {
      const m = queue.shift();
      if (players[m.to]) players[m.to].handle(m.msg);
    }
    if (now % 3000 < ms) {
      players.h.tick();
      players.g.tick();
    }
  }
  const settle = (ms) => {
    for (let t = 0; t < (ms || 20000); t += 50) step(50);
  };
  return { players, step, settle, rand, sendFrom, clock, set: (role, s) => (players[role] = s) };
}

const d = (w, role) => info(w.players[role].game, role);

// On your turn, put a stone near the others (so games end in a five). Long games end in a resignation.
function act(w, role, maxPly) {
  const s = w.players[role];
  const g = s.game;
  const di = info(g, role);
  if (!di.myTurn) return;
  if (di.n >= (maxPly || 400)) {
    s.update((gg) => (resign(gg, role) ? undefined : false));
    return;
  }
  const board = position(g);
  const n = board.size;
  const free = [];
  for (let i = 0; i < n * n; i++) {
    if (board.cells[i]) continue;
    const x = i % n;
    const y = Math.floor(i / n);
    let near = g.moves.length === 0;
    for (const j of g.moves) if (Math.abs((j % n) - x) <= 1 && Math.abs(Math.floor(j / n) - y) <= 1) near = true;
    if (near) free.push(i);
  }
  const mv = free[Math.floor(w.rand() * free.length)];
  s.update((gg) => (playMove(gg, role, mv) ? undefined : false));
}

const same = (w) => {
  const h = w.players.h.game;
  const g = w.players.g.game;
  return h.gid === g.gid && h.size === g.size && h.moves.join() === g.moves.join() && JSON.stringify(d(w, 'h').result) === JSON.stringify(d(w, 'g').result);
};

function runGame(w, maxMs, maxPly) {
  for (let t = 0; t < maxMs; t += 50) {
    w.step(50);
    act(w, 'h', maxPly);
    act(w, 'g', maxPly);
    if (d(w, 'h').result && d(w, 'g').result && same(w)) return true;
  }
  return false;
}

const at = (name, size = 15) => parsePoint(name, size);

function playLine(w, line) {
  for (const name of line) {
    const role = d(w, 'h').turn === d(w, 'h').me ? 'h' : 'g';
    assert.ok(w.players[role].update((g) => (playMove(g, role, at(name, g.size)) ? undefined : false)), name);
    for (let t = 0; t < 60000 && !same(w); t += 50) w.step(50);
    assert.ok(same(w), 'synced after ' + name);
  }
}

test('full games converge over a lossy relay', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const w = world(seed, { host: seed % 2 ? 'b' : 'w', size: [9, 13, 15][seed % 3] });
    assert.ok(runGame(w, 60 * 60 * 1000), 'game finished, seed ' + seed);
    w.settle();
    assert.ok(same(w), 'same stones and result, seed ' + seed);
    assert.equal(d(w, 'g').me, seed % 2 ? 'w' : 'b');
    assert.equal(w.players.g.game.size, [9, 13, 15][seed % 3], 'the host chose the board');
    assert.equal(d(w, 'h').result.reason, 'five');
  }
});

test('the guest plays the colour the host leaves, and Black moves first', () => {
  const w = world(3, { host: 'w', drop: 0, dup: 0 });
  w.settle(1000);
  assert.equal(d(w, 'g').me, 'b');
  assert.ok(d(w, 'g').myTurn);
  assert.equal(d(w, 'h').myTurn, false);
  assert.equal(playMove(w.players.h.game, 'h', at('h8')), false, 'the host cannot play for Black');
  w.players.g.update((g) => (playMove(g, 'g', at('h8')) ? undefined : false));
  w.settle(1000);
  assert.deepEqual(w.players.h.game.moves, [at('h8')]);
});

test('a player cannot play for the other side, out of turn, or on a taken point', () => {
  const w = world(5, { drop: 0, dup: 0 });
  w.settle(1000);
  assert.equal(playMove(w.players.g.game, 'g', at('h8')), false, 'not your turn');
  assert.ok(w.players.h.update((gg) => (playMove(gg, 'h', at('h8')) ? undefined : false)));
  assert.equal(playMove(w.players.h.game, 'h', at('h9')), false, 'twice in a row');
  w.settle(1000);
  const g = w.players.g.game;
  assert.equal(playMove(g, 'g', at('h8')), false, 'taken');
  assert.equal(playMove(g, 'g', 999), false, 'off the board');
  assert.equal(playMove(g, 'g', 'h9'), false, 'not a point number');
  assert.ok(playMove(g, 'g', at('h9')));
});

test('forged stones from the other device are ignored', () => {
  const w = world(13, { drop: 0, dup: 0 });
  w.settle(1000);
  const victim = w.players.h;
  const g = victim.game;
  // The guest (White) tries to slip in a Black stone, then a stone on a taken point.
  victim.handle({ t: 'st', inst: 'evil', rev: 999, seen: 0, gid: g.gid, moves: [at('h8')] });
  assert.deepEqual(victim.game.moves, []);
  victim.update((gg) => (playMove(gg, 'h', at('h8')) ? undefined : false));
  victim.handle({ t: 'st', inst: 'evil', rev: 1000, seen: 0, gid: g.gid, moves: [at('h8'), at('h8')] });
  assert.deepEqual(victim.game.moves, [at('h8')]);
  victim.handle({ t: 'st', inst: 'evil', rev: 1001, seen: 0, gid: g.gid, moves: [at('a1'), at('a2')] });
  assert.deepEqual(victim.game.moves, [at('h8')], 'a different history is not merged');
});

test('undo: only the player who just moved, and only before the reply', () => {
  const w = world(21);
  w.settle(1000);
  playLine(w, ['h8', 'h9', 'i8']);
  // Black (host) just moved: Black may undo, White may not.
  assert.ok(d(w, 'h').canUndo);
  assert.equal(d(w, 'g').canUndo, false);
  assert.equal(askUndo(w.players.g.game, 'g'), false);
  w.players.h.update((g) => (askUndo(g, 'h') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.g.game.moves, [at('h8'), at('h9')]);
  assert.equal(w.players.g.game.gid, 2);
  assert.ok(d(w, 'h').myTurn, 'Black to play again');

  playLine(w, ['g8', 'g9']);
  assert.ok(d(w, 'g').canUndo);
  w.players.g.update((g) => (askUndo(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.h.game.moves, [at('h8'), at('h9'), at('g8')]);
  assert.equal(d(w, 'g').myTurn, true);
});

test('undo is too late once the other player has moved', () => {
  const w = world(23, { drop: 0, dup: 0, delay: 1 });
  w.settle(1000);
  playLine(w, ['h8', 'h9']);
  w.players.h.update((g) => (playMove(g, 'h', at('i8')) ? undefined : false));
  w.players.g.update((g) => (askUndo(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(w.players.g.game.moves, [at('h8'), at('h9'), at('i8')]);
  assert.ok(d(w, 'g').undoLate);
  assert.equal(w.players.g.game.gid, 1);
});

test('five in a row is seen on both devices, and nothing is played after it', () => {
  const w = world(11, { drop: 0.3 });
  w.settle(1000);
  playLine(w, ['d8', 'd9', 'e8', 'e9', 'f8', 'f9', 'g8', 'g9', 'h8']);
  assert.deepEqual(d(w, 'h').result.winner, 'b');
  assert.deepEqual(d(w, 'g').result.winner, 'b');
  assert.equal(playMove(w.players.g.game, 'g', at('h9')), false);
});

test('rematch: both ask, the host starts game 2 with colours swapped on the same board', () => {
  const w = world(42, { size: 9 });
  assert.ok(runGame(w, 60 * 60 * 1000));
  const hostColor = d(w, 'h').me;
  w.players.h.update((g) => (askRematch(g, 'h') ? undefined : false));
  w.settle(3000);
  assert.equal(w.players.g.game.gid, 1, 'one vote is not enough');
  w.players.g.update((g) => (askRematch(g, 'g') ? undefined : false));
  for (let k = 0; k < 400 && w.players.g.game.gid !== 2; k++) w.step(50);
  assert.equal(w.players.h.game.gid, 2);
  assert.equal(w.players.g.game.gid, 2);
  assert.equal(w.players.g.game.size, 9);
  assert.notEqual(d(w, 'h').me, hostColor);
  assert.notEqual(d(w, 'g').me, d(w, 'h').me);
  assert.deepEqual(w.players.g.game.moves, []);
  assert.ok(runGame(w, 60 * 60 * 1000));
});

test('resigning ends the game for both, even with a stone in flight', () => {
  const w = world(9, { drop: 0, dup: 0, delay: 1 });
  w.settle(1000);
  playLine(w, ['h8', 'h9']);
  w.players.h.update((g) => (playMove(g, 'h', at('i8')) ? undefined : false));
  w.players.g.update((g) => (resign(g, 'g') ? undefined : false));
  w.settle(5000);
  assert.ok(same(w));
  assert.deepEqual(d(w, 'h').result, { winner: 'b', reason: 'resign', loser: 'w' });
});

test('a page reload mid-game resumes from saved state', () => {
  const w = world(7);
  for (let t = 0; t < 10 * 60 * 1000 && w.players.h.game.moves.length < 12; t += 50) {
    w.step(50);
    act(w, 'h');
    act(w, 'g');
  }
  assert.ok(w.players.h.game.moves.length >= 12);
  const saved = JSON.parse(JSON.stringify({ game: w.players.g.game, rev: w.players.g.rev }));
  w.set('g', new Session({ role: 'g', game: saved.game, rev: saved.rev, send: w.sendFrom('g'), now: w.clock }));
  assert.ok(runGame(w, 60 * 60 * 1000));
  w.settle();
  assert.ok(same(w));
});
