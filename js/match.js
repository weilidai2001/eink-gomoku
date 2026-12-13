// One online game between host ('h') and guest ('g'), as plain data that can be saved and sent.
// The same design as E-ink Chess:
//
// The moves list is shared, but each player only ever adds stones for their own colour and
// checks the other player's stones against the rules before taking them. Everything else a
// player says (resigning, asking to undo, asking for a rematch) is a field only that player
// writes. Both sides send their whole public state and merge what they receive, so a lost or
// repeated message never breaks the game.
//
// The host decides the game number, the colours and the board size. An undo or a rematch is a
// new game number carrying the moves to keep, which the guest follows; that keeps the two
// devices from ever disagreeing about which stone was taken back.
//
// Undo is only for the player who just moved, and only until the other player replies: on two
// devices nobody can take back the other player's stone for them.

import { Game, SIZES, other, turnAt } from './rules.js';

export { other, turnAt };

export function colorOf(g, role) {
  return role === 'h' ? g.host : other(g.host);
}

function blank() {
  return { resign: false, undo: null, again: false };
}

// gid 0 is the guest's placeholder until the host's game arrives.
export function newGame(gid, host, size, moves) {
  const s = SIZES.indexOf(size) >= 0 ? size : 15;
  return Object.assign({ gid, host, size: s, moves: moves ? moves.slice() : [] }, blank(), { peer: blank() });
}

/** The position after the game's moves. */
export function position(g) {
  return Game.from(g.size, g.moves);
}

function cleanMoves(size, list) {
  const game = new Game(size);
  if (Array.isArray(list)) for (const i of list) if (!game.play(i)) break;
  return game.moves.slice();
}

export function undoValid(at, by, n) {
  return at === n && n > 0 && turnAt(n) !== by;
}

// Everything the interface needs to know about a game, from one player's side.
export function info(g, role) {
  const game = position(g);
  const n = g.moves.length;
  const me = colorOf(g, role);
  const them = other(me);
  let result = g.gid ? game.result : null;
  if (g.gid && !result && (g.resign || g.peer.resign)) {
    // Both resigned at once: settle it the same way on both devices.
    const loser = (g.resign && me === 'b') || (g.peer.resign && them === 'b') ? 'b' : 'w';
    result = { winner: other(loser), reason: 'resign', loser };
  }
  const live = g.gid > 0 && !result;
  return {
    me,
    them,
    n,
    turn: turnAt(n),
    result,
    live,
    myTurn: live && turnAt(n) === me,
    canUndo: live && undoValid(n, me, n),
    // I asked to undo, but the other player moved first
    undoLate: g.undo !== null && g.undo < n,
  };
}

// Has anything happened that would be lost by starting over?
export function inProgress(g) {
  return g.gid > 0 && g.moves.length > 0 && !info(g, 'h').result;
}

// ---- local actions: each changes only this player's fields and returns false if nothing changed

export function playMove(g, role, point) {
  const d = info(g, role);
  if (!d.myTurn) return false;
  const game = position(g);
  if (!game.play(point)) return false;
  g.moves.push(point);
  g.undo = null;
  return true;
}

export function askUndo(g, role) {
  const d = info(g, role);
  if (!d.canUndo || g.undo === d.n) return false;
  g.undo = d.n;
  return true;
}

export function resign(g, role) {
  if (!info(g, role).live || g.resign) return false;
  g.resign = true;
  return true;
}

export function askRematch(g, role) {
  if (!info(g, role).result || g.again) return false;
  g.again = true;
  return true;
}

// ---- sending and merging ----------------------------------------------------------------

// What this player tells the other.
export function publicState(g, role) {
  const out = { gid: g.gid, moves: g.moves, resign: g.resign, undo: g.undo, again: g.again };
  if (role === 'h') {
    out.host = g.host;
    out.size = g.size;
  }
  return out;
}

const ply = (x) => (Number.isInteger(x) && x >= 0 ? x : null);

// Merge the other player's state into ours. Returns { game, changed, reset }.
export function applyPeer(game, role, msg) {
  let g = game;
  let changed = false;
  let reset = false;

  if (role === 'g') {
    if (!Number.isInteger(msg.gid) || msg.gid < 1 || (msg.host !== 'b' && msg.host !== 'w') || SIZES.indexOf(msg.size) < 0) {
      return { game: g, changed, reset };
    }
    if (msg.gid !== g.gid || msg.host !== g.host || msg.size !== g.size) {
      g = newGame(msg.gid, msg.host, msg.size, cleanMoves(msg.size, msg.moves));
      changed = true;
      reset = true;
    }
  }
  if (msg.gid !== g.gid) return { game: g, changed, reset };

  const peer = g.peer;
  const set = (key, value) => {
    if (JSON.stringify(peer[key]) !== JSON.stringify(value)) {
      peer[key] = value;
      changed = true;
    }
  };
  set('resign', msg.resign === true);
  set('undo', ply(msg.undo));
  set('again', msg.again === true);

  // Moves: take the other player's new stones, but never one for our colour and never one the
  // rules do not allow. A stone that arrives after a resignation still goes in the list, so both
  // devices keep the same list; the result does not change.
  const me = colorOf(g, role);
  const theirs = Array.isArray(msg.moves) ? msg.moves : [];
  let board = null;
  for (let i = 0; i < theirs.length; i++) {
    if (i < g.moves.length) {
      if (g.moves[i] !== theirs[i]) break;
      continue;
    }
    if (turnAt(i) === me) break;
    if (!board) board = position(g);
    if (!board.play(theirs[i])) break;
    g.moves.push(theirs[i]);
    changed = true;
  }
  return { game: g, changed, reset };
}

// Host only, after every change: carry out an undo, or start the rematch both players asked for.
export function hostAdvance(g) {
  if (!g.gid) return g;
  const d = info(g, 'h');
  if (d.result) return g.again && g.peer.again ? newGame(g.gid + 1, other(g.host), g.size) : g;
  if ((g.undo === d.n && undoValid(g.undo, d.me, d.n)) || (g.peer.undo === d.n && undoValid(g.peer.undo, d.them, d.n))) {
    return newGame(g.gid + 1, g.host, g.size, g.moves.slice(0, d.n - 1));
  }
  return g;
}
