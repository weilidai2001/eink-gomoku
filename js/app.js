import { Game, NAME, SIZES, other, pointName, starPoints, stoneOf, turnAt } from './rules.js';
import { threats } from './ai.js';
import { LEVELS, levelInfo } from './levels.js';
import { ask, warmUp } from './brain.js';
import * as match from './match.js';
import { Session } from './session.js';
import { Relay } from './net.js';

const params = new URLSearchParams(location.search);
// ?seat=b keeps a second copy of everything apart, so two tabs on one computer can play each other.
const SEAT = (params.get('seat') || '').replace(/\W/g, '');
const SUFFIX = SEAT ? ':' + SEAT : '';
const STORAGE_KEY = 'eink-gomoku:v1' + SUFFIX;
const ONLINE_KEY = 'eink-gomoku:online:v1' + SUFFIX;
const RECORD_KEY = 'eink-gomoku:record:v1' + SUFFIX;
const DEFAULTS = {
  size: 15,
  view: 'fixed', // two players on one tablet: 'fixed' or 'table' (face to face)
  place: 'tap', // 'tap' places at once, 'confirm' needs a second tap on the same point
  helpers: 'five', // 'off', 'five' (a five to make or to stop), 'three' (open threes too)
  numbers: false,
  coords: true,
  level: 1,
  human: 'b',
};
// The computer waits at least this long, so a child sees it "think" and the move does not
// land while their finger is still on the screen.
const THINK_MS = 700;

const $ = (sel, root = document) => root.querySelector(sel);

// Local game (one device): `mode` is 'two' (two players) or 'ai' (against the computer).
let settings = { ...DEFAULTS };
let mode = 'two';
let game = new Game(15);
let level = 1;
let human = 'b';

// Interface state.
let pending = -1; // a stone waiting for its confirming tap
let hint = -1;
let hidden = -1; // the stone hidden while the last move replays
let thinking = 0; // non-zero while the computer is choosing; the request's token
let thinkToken = 0;
let notice = '';
let points = [];
let pointSig = [];
let built = ''; // the board geometry the DOM was built for
let wakeLock = null;
let levelPick = 1;
let colorPick = 'b';
let record = loadRecord();

// Online play. `net` is what is saved: { room, game, rev, pick }.
let net = loadOnline();
let session = null;
let relay = null;
let beat = null;
let screen = null; // 'join' or 'levels' while that screen is open
let joinCode = '';
let openedAt = 0;
let seen = null; // the online game as last shown: { gid, host, size, moves }
let shownEnd = '';

// ---- small DOM helpers: only touch the DOM when something changed, so the
// e-ink panel repaints as little as possible.

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function setHTML(el, html) {
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
}

function toggle(el, cls, on) {
  if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

function show(el, on) {
  if (el.hidden === on) el.hidden = !on;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const label = (i, size) => pointName(i, size).toUpperCase();

// ---- what is being played ------------------------------------------------------------

function role() {
  return net.room ? net.room.role : 'h';
}

// The online game from this player's side, or null when playing on one device.
function online() {
  return session ? match.info(session.game, role()) : null;
}

// The board on screen: the online game's or the local one.
let shared = { key: '', game: null };
function board() {
  if (!session) return game;
  const g = session.game;
  const key = `${g.gid}:${g.size}:${g.moves.join(',')}`;
  if (shared.key !== key) shared = { key, game: match.position(g) };
  return shared.game;
}

function result() {
  return session ? online().result : game.result;
}

function computerColor() {
  return mode === 'ai' ? other(human) : null;
}

// Can a person tap a stone onto the board right now?
function humanTurn() {
  if (session) return online().myTurn;
  if (result()) return false;
  if (mode === 'ai') return game.turn() === human && !thinking;
  return true;
}

function tableView() {
  return !session && mode === 'two' && settings.view === 'table';
}

// ---- layout ---------------------------------------------------------------

function layout() {
  const app = $('#app');
  const W = window.innerWidth;
  const H = window.innerHeight;
  document.documentElement.style.setProperty('--app-h', `${H}px`);
  const landscape = W > H * 1.15;
  toggle(app, 'landscape', landscape);
  toggle(app, 'portrait', !landscape);
  toggle(app, 'narrow', !landscape && W < 560);

  const n = board().size;
  const pad = 8;
  const gap = 6;
  const frame = 6;
  const gutter = settings.coords ? 22 : 6;
  let avail;
  if (landscape) {
    avail = Math.min(H - 2 * pad, W - 2 * pad - gap - 300);
  } else {
    const h = (sel) => $(sel).getBoundingClientRect().height;
    const reserved = h('#player-top') + h('#player-bottom') + h('#info') + h('#controls') + 4 * gap + 2 * pad;
    avail = Math.min(W - 2 * pad, H - reserved);
  }
  const cell = Math.max(18, Math.floor((avail - frame - 2 * gutter) / n));
  app.style.setProperty('--cell', `${cell}px`);
  app.style.setProperty('--gutter', `${gutter}px`);
  app.style.setProperty('--n', String(n));
  buildBoard(n, cell, gutter);
}

// The lines, star points and coordinates are one drawing, made again only when the board
// changes size; stones and marks live in one element per point on top of it.
function buildBoard(n, cell, gutter) {
  const key = `${n}:${cell}:${gutter}`;
  if (key === built) return;
  built = key;
  const inner = n * cell + 2 * gutter;
  const c = (k) => gutter + k * cell + cell / 2;
  const first = c(0);
  const last = c(n - 1);
  let svg = '';
  for (let k = 0; k < n; k++) {
    const w = k === 0 || k === n - 1 ? 3 : 1.6;
    svg += `<line x1="${first}" y1="${c(k)}" x2="${last}" y2="${c(k)}" stroke-width="${w}"/>`;
    svg += `<line x1="${c(k)}" y1="${first}" x2="${c(k)}" y2="${last}" stroke-width="${w}"/>`;
  }
  const r = Math.max(3, cell * 0.1);
  for (const i of starPoints(n)) svg += `<circle cx="${c(i % n)}" cy="${c(Math.floor(i / n))}" r="${r}"/>`;
  if (gutter > 10) {
    const fs = Math.min(15, gutter * 0.7);
    for (let k = 0; k < n; k++) {
      const name = pointName(k + (n - 1) * n, n);
      const col = name[0].toUpperCase();
      // On all four sides, so the board reads the same from either end of a table.
      svg += `<text x="${c(k)}" y="${inner - gutter / 2}" font-size="${fs}">${col}</text>`;
      svg += `<text x="${c(k)}" y="${gutter / 2}" font-size="${fs}">${col}</text>`;
      svg += `<text x="${gutter / 2}" y="${c(k)}" font-size="${fs}">${n - k}</text>`;
      svg += `<text x="${inner - gutter / 2}" y="${c(k)}" font-size="${fs}">${n - k}</text>`;
    }
  }
  const grid = $('#board .grid');
  grid.setAttribute('viewBox', `0 0 ${inner} ${inner}`);
  grid.setAttribute('width', inner);
  grid.setAttribute('height', inner);
  grid.innerHTML = svg;

  const host = $('#board .points');
  host.textContent = '';
  points = [];
  pointSig = [];
  for (let i = 0; i < n * n; i++) {
    const el = document.createElement('div');
    el.className = 'pt';
    el.dataset.i = String(i);
    el.setAttribute('role', 'gridcell');
    points.push(el);
    host.appendChild(el);
  }
  const overlay = $('#board .overlay');
  overlay.setAttribute('viewBox', `0 0 ${inner} ${inner}`);
  overlay.setAttribute('width', inner);
  overlay.setAttribute('height', inner);
  overlay.dataset.html = '';
}

// ---- board ----------------------------------------------------------------

function helperMarks(b) {
  const marks = new Map();
  if (settings.helpers === 'off' || result() || !humanTurn()) return { marks, text: '', alert: false };
  const me = b.turn();
  const mine = threats(b.cells, b.size, stoneOf(me));
  const theirs = threats(b.cells, b.size, stoneOf(other(me)));
  const who = session || mode === 'ai' ? 'You' : NAME[me];
  const them = session ? 'The other player' : mode === 'ai' ? levelInfo(level).name : NAME[other(me)];
  if (mine.five.length) {
    for (const i of mine.five) marks.set(i, 'chance');
    return { marks, text: `${who} can make five! Look for the double ring.`, alert: true };
  }
  if (theirs.five.length) {
    for (const i of theirs.five) marks.set(i, 'danger');
    return { marks, text: `Watch out! ${them} can make five. Block the dashed ring.`, alert: true };
  }
  // An open four of your own wins before their open three can, so it comes first.
  if (settings.helpers === 'three' && mine.win4.length) {
    for (const i of mine.win4) marks.set(i, 'chance4');
    return { marks, text: `${who} can make an open four and win! Look for the small double rings.`, alert: false };
  }
  if (settings.helpers === 'three' && theirs.win4.length) {
    for (const i of theirs.win4) marks.set(i, 'three');
    return { marks, text: `${them} has an open three. Block one end (the thin rings).`, alert: false };
  }
  return { marks, text: '', alert: false };
}

function renderBoard(helper) {
  const b = board();
  const n = b.size;
  if (points.length !== n * n) layout();
  const board$ = $('#board');
  toggle(board$, 'numbers', settings.numbers);
  const moves = b.moves;
  const last = moves.length ? moves[moves.length - 1] : -1;
  const order = settings.numbers ? new Map(moves.map((i, k) => [i, k + 1])) : null;
  const res = result();
  const line = res && res.line ? new Set(res.line) : null;
  for (let i = 0; i < n * n; i++) {
    const el = points[i];
    const color = i === hidden ? null : b.get(i);
    const marks = [];
    if (color && i === last && !line) marks.push('last');
    if (line && line.has(i)) marks.push('win');
    if (!color) {
      if (i === pending) marks.push('ghost', 'ghost-' + b.turn());
      else if (i === hint) marks.push('hint');
      else if (helper.marks.has(i)) marks.push(helper.marks.get(i));
    }
    const num = color && order ? order.get(i) : '';
    const sig = `${color || '-'} ${marks.join(' ')} ${num}`;
    if (pointSig[i] === sig) continue;
    pointSig[i] = sig;
    el.className = 'pt ' + marks.join(' ');
    el.setAttribute('aria-label', `${label(i, n)}${color ? ', ' + NAME[color].toLowerCase() + ' stone' : ''}`);
    el.innerHTML = color ? `<span class="stone ${color}">${num ? `<span class="num">${num}</span>` : ''}</span>` : '';
  }
  // The winning row: one line through the centres of its stones.
  let over = '';
  if (line && hidden < 0) {
    const cell = parseFloat(getComputedStyle($('#app')).getPropertyValue('--cell')) || 40;
    const gutter = settings.coords ? 22 : 6;
    const at = (i) => [gutter + (i % n) * cell + cell / 2, gutter + Math.floor(i / n) * cell + cell / 2];
    const [x1, y1] = at(res.line[0]);
    const [x2, y2] = at(res.line[res.line.length - 1]);
    const w = Math.max(4, cell * 0.16);
    over =
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${w + 6}" stroke-linecap="round"/>` +
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="${w}" stroke-linecap="round"/>`;
  }
  const overlay = $('#board .overlay');
  if (overlay.dataset.html !== over) {
    overlay.innerHTML = over;
    overlay.dataset.html = over;
  }
}

// ---- players, info strip, controls ------------------------------------------------

function sideInfo(color) {
  const b = board();
  const res = result();
  const toMove = !res && b.turn() === color;
  let name;
  let status = '';
  if (session) {
    const d = online();
    const mine = color === d.me;
    name = mine ? `You (${NAME[color]})` : NAME[color];
    if (!mine && !session.peerOnline()) status = 'offline';
    else if (toMove) status = mine ? 'your turn' : 'thinking';
  } else if (mode === 'ai') {
    if (color === human) {
      name = `You (${NAME[color]})`;
      if (toMove) status = 'your turn';
    } else {
      const l = levelInfo(level);
      name = l.name;
      status = toMove ? 'thinking…' : `Level ${l.level}`;
    }
  } else {
    name = NAME[color];
    if (toMove) status = 'to play';
  }
  if (res && res.winner === color) status = 'wins!';
  return { name, status, active: toMove };
}

function renderPlayer(el, color, rotated) {
  const s = sideInfo(color);
  setHTML($('.player-stone', el), `<span class="stone ${color}"></span>`);
  setText($('.player-name', el), s.name);
  setText($('.player-status', el), s.status);
  toggle(el, 'active', s.active);
  toggle(el, 'rot', rotated);
}

function bottomColor() {
  if (session) return online().me;
  if (mode === 'ai') return human;
  return 'b';
}

function renderPlayers() {
  const bottom = bottomColor();
  renderPlayer($('#player-bottom'), bottom, false);
  renderPlayer($('#player-top'), other(bottom), tableView());
}

function resultText(res) {
  if (!res) return '';
  if (!res.winner) return 'A draw: the board is full.';
  if (session) {
    const d = online();
    if (res.reason === 'resign') return res.winner === d.me ? 'The other player resigned. You win!' : 'You resigned.';
    return res.winner === d.me ? 'You win! Five in a row.' : `${NAME[res.winner]} wins: five in a row.`;
  }
  if (mode === 'ai') {
    if (res.reason === 'resign') return 'You gave up this game.';
    return res.winner === human ? 'You win! Five in a row.' : `${levelInfo(level).name} wins this time.`;
  }
  if (res.reason === 'resign') return `${NAME[res.loser]} gave up. ${NAME[res.winner]} wins.`;
  return `${NAME[res.winner]} wins: five in a row.`;
}

function lastMoveText() {
  const b = board();
  const n = b.moves.length;
  if (!n) {
    if (session) return online().myTurn ? 'You start: tap a point.' : 'Black starts.';
    if (mode === 'ai') return human === 'b' ? 'You start: tap any point.' : '';
    return 'Black starts: tap any point.';
  }
  const i = b.moves[n - 1];
  const c = turnAt(n - 1);
  let who = NAME[c];
  if (session) who = c === online().me ? 'You' : NAME[c];
  else if (mode === 'ai') who = c === human ? 'You' : levelInfo(level).name;
  return `${who} played ${label(i, b.size)}`;
}

function infoView(helper) {
  const res = result();
  const d = online();
  if (res) {
    let buttons = [];
    if (session) {
      if (session.game.again) buttons = [];
      else buttons = [{ id: 'rematch', label: 'Rematch' }];
      const text = session.game.peer.again && !session.game.again ? 'They want a rematch!' : session.game.again ? 'Waiting for a rematch…' : resultText(res);
      return { text, buttons, alert: true };
    }
    buttons = [{ id: 'again', label: 'Again' }];
    return { text: resultText(res), buttons, alert: true };
  }
  if (notice) return { text: notice, buttons: [], alert: false };
  if (d && d.undoLate) return { text: 'Too late to undo: they already played.', buttons: [], alert: false };
  if (session && !session.peerOnline() && Date.now() - openedAt > 8000) {
    return { text: 'The other player is offline. Their moves arrive when they are back.', buttons: [], alert: false };
  }
  if (pending >= 0) return { text: `Tap ${label(pending, board().size)} again to put your stone there.`, buttons: [], alert: false };
  if (hint >= 0) return { text: `Hint: try the ring at ${label(hint, board().size)}.`, buttons: [], alert: false };
  if (helper.text) return { text: helper.text, buttons: [], alert: helper.alert };
  return null;
}

function renderInfo(helper) {
  const v = infoView(helper);
  const replay = $('#replay');
  const text = $('#info-text');
  show(replay, !v);
  show(text, Boolean(v));
  toggle($('#info'), 'alert', Boolean(v && v.alert));
  if (v) {
    setText(text, v.text);
    setHTML($('#info-buttons'), v.buttons.map((b) => `<button type="button" data-info="${b.id}">${b.label}</button>`).join(''));
  } else {
    setText($('#last-move'), lastMoveText());
    replay.disabled = board().moves.length === 0;
    setHTML($('#info-buttons'), '');
  }
}

function canUndo() {
  if (session) return online().canUndo;
  // Against the computer, undo goes back to your own previous turn, so you need a stone down.
  if (mode === 'ai') return game.moves.some((_, k) => turnAt(k) === human);
  return game.moves.length > 0;
}

function renderControls() {
  const res = result();
  const undo = $('[data-action="undo"]');
  undo.disabled = !canUndo();
  const hintBtn = $('[data-action="hint"]');
  show(hintBtn, !session);
  hintBtn.disabled = Boolean(res) || !humanTurn();
  const resign = $('[data-action="resign"]');
  show(resign, Boolean(session));
  resign.disabled = !(session && online().live);
}

function render() {
  renderScreens();
  const helper = helperMarks(board());
  renderBoard(helper);
  renderPlayers();
  renderInfo(helper);
  renderControls();
}

// ---- playing -------------------------------------------------------------------------

function clearMarks() {
  pending = -1;
  hint = -1;
}

function tapPoint(i) {
  if (isModalOpen() || screenName()) return;
  const b = board();
  if (result()) {
    showResult();
    return;
  }
  if (!humanTurn()) {
    if (session) notice = online().live ? 'Wait for the other player’s stone.' : '';
    render();
    if (session) setTimeout(() => {
      notice = '';
      render();
    }, 1800);
    return;
  }
  if (b.get(i)) {
    if (pending >= 0) {
      pending = -1;
      render();
    }
    return;
  }
  if (settings.place === 'confirm' && pending !== i) {
    pending = i;
    hint = -1;
    render();
    return;
  }
  clearMarks();
  notice = '';
  if (session) {
    act((g, r) => match.playMove(g, r, i));
    return;
  }
  if (!game.play(i)) return;
  afterLocalMove();
}

function afterLocalMove() {
  save();
  render();
  if (result()) {
    finishLocal();
    return;
  }
  think();
}

// Ask the computer for its move if it is its turn.
function think() {
  if (session || mode !== 'ai' || result() || game.turn() !== computerColor() || thinking) return;
  const token = ++thinkToken;
  thinking = token;
  render();
  const started = Date.now();
  const req = { kind: 'move', size: game.size, moves: game.moves.slice(), level, seed: Math.floor(Math.random() * 2 ** 31) };
  ask(req).then((move) => {
    const wait = Math.max(0, THINK_MS - (Date.now() - started));
    setTimeout(() => {
      if (thinking !== token) return;
      thinking = 0;
      if (move === null || move < 0 || !game.play(move)) {
        render();
        return;
      }
      save();
      render();
      if (result()) finishLocal();
    }, wait);
  });
}

function stopThinking() {
  thinking = 0;
  thinkToken++;
}

function undo() {
  if (session) {
    act(match.askUndo);
    return;
  }
  if (!canUndo()) return;
  stopThinking();
  clearMarks();
  game.undo();
  // Against the computer, go back to your own turn.
  if (mode === 'ai') while (game.moves.length && game.turn() !== human) game.undo();
  save();
  render();
  think();
}

function getHint() {
  if (session || !humanTurn()) return;
  const token = ++thinkToken;
  notice = 'Thinking of a hint…';
  render();
  ask({ kind: 'hint', size: game.size, moves: game.moves.slice() }).then((move) => {
    if (thinkToken !== token) return;
    notice = '';
    pending = -1;
    hint = move === null ? -1 : move;
    render();
  });
}

function startLocal(newMode, opts) {
  stopThinking();
  clearMarks();
  notice = '';
  mode = newMode;
  game = new Game(settings.size);
  if (mode === 'ai') {
    level = opts.level;
    human = opts.human;
    settings.level = level;
    settings.human = human;
  }
  save();
  layout();
  render();
  think();
}

function again() {
  if (session) return;
  if (mode === 'ai') startLocal('ai', { level, human });
  else startLocal('two');
}

// ---- results and the level record --------------------------------------------------

function loadRecord() {
  try {
    const r = JSON.parse(localStorage.getItem(RECORD_KEY));
    return r && typeof r === 'object' ? r : {};
  } catch {
    return {};
  }
}

function saveRecord() {
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(record));
  } catch {
    // Private mode or storage full: the record is just not kept.
  }
}

function recordOf(l) {
  return Object.assign({ w: 0, l: 0, d: 0, streak: 0 }, record[l]);
}

function finishLocal() {
  const res = result();
  if (mode === 'ai' && res) {
    const r = recordOf(level);
    if (!res.winner) r.d++;
    else if (res.winner === human) {
      r.w++;
      r.streak = r.streak > 0 ? r.streak + 1 : 1;
    } else {
      r.l++;
      r.streak = r.streak < 0 ? r.streak - 1 : -1;
    }
    record[level] = r;
    saveRecord();
  }
  // Let the last stone and the winning line paint before the box covers part of the board.
  setTimeout(showResult, 900);
}

// The result box goes to the half of the screen away from the winning line, so both show.
function resultPlace(res) {
  if (!res.line) return '';
  const n = board().size;
  const mid = res.line[Math.floor(res.line.length / 2)];
  return Math.floor(mid / n) < n / 2 ? 'bottom' : 'top';
}

function showResult() {
  const res = result();
  if (!res || isModalOpen()) return;
  const place = resultPlace(res);
  const five = res.reason === 'five';
  if (session) {
    const d = online();
    let body = 'The board is full.';
    if (res.reason === 'resign') body = res.winner === d.me ? 'The other player resigned.' : 'You resigned.';
    else if (five) body = res.winner === d.me ? 'Five in a row. Well played!' : 'They made five in a row.';
    openModal({
      title: !res.winner ? 'Draw' : res.winner === d.me ? 'You win!' : `${NAME[res.winner]} wins`,
      body: `<p>${esc(body)}</p>`,
      buttons: [
        { label: 'Rematch', value: 'rematch', primary: true },
        { label: 'Look at the board', value: null },
      ],
      place,
    }).then((v) => {
      if (v === 'rematch') act(match.askRematch);
    });
    return;
  }
  if (mode === 'ai') {
    const l = levelInfo(level);
    const r = recordOf(level);
    const won = res.winner === human;
    const buttons = [];
    let body = !res.winner
      ? '<p>The board is full: nobody made five.</p>'
      : won
        ? `<p>Five in a row against ${esc(l.name)} (Level ${l.level}).</p>`
        : `<p>${esc(l.name)} made five in a row this time.</p>`;
    if (won && level < 10 && (r.w >= 3 || r.streak >= 2)) {
      const next = levelInfo(level + 1);
      body += `<p>You have beaten ${esc(l.name)} ${r.w === 1 ? 'once' : r.w === 2 ? 'twice' : r.w + ' times'}. Ready for Level ${next.level}, ${esc(next.name)}?</p>`;
      buttons.push({ label: `Play Level ${next.level}`, value: 'next', primary: true });
      buttons.push({ label: 'Play again', value: 'again' });
    } else if (!won && res.winner && level > 1 && r.streak <= -3) {
      const prev = levelInfo(level - 1);
      body += `<p>${esc(l.name)} is tricky! Want to practise with Level ${prev.level}, ${esc(prev.name)}?</p>`;
      buttons.push({ label: 'Play again', value: 'again', primary: true });
      buttons.push({ label: `Play Level ${prev.level}`, value: 'prev' });
    } else {
      buttons.push({ label: 'Play again', value: 'again', primary: true });
    }
    buttons.push({ label: 'Look at the board', value: null });
    openModal({ title: won ? 'You win!' : !res.winner ? 'Draw' : 'Good game!', body, buttons, place }).then((v) => {
      if (v === 'again') again();
      else if (v === 'next') startLocal('ai', { level: level + 1, human });
      else if (v === 'prev') startLocal('ai', { level: level - 1, human });
    });
    return;
  }
  openModal({
    title: !res.winner ? 'Draw' : `${NAME[res.winner]} wins!`,
    body: `<p>${five ? 'Five in a row.' : 'The board is full: nobody made five.'}</p>`,
    buttons: [
      { label: 'New game', value: 'again', primary: true },
      { label: 'Look at the board', value: null },
    ],
    rotate: tableView() && res.winner === 'w',
    place,
  }).then((v) => {
    if (v === 'again') again();
  });
}

// ---- replay the last move --------------------------------------------------------------
// E-ink shows a new stone with no movement to catch the eye, so Replay takes the last stone
// off for a moment and puts it back: two repaints, easy to spot.

function replayLast() {
  const b = board();
  if (!b.moves.length || hidden >= 0) return;
  hidden = b.moves[b.moves.length - 1];
  render();
  setTimeout(() => {
    hidden = -1;
    render();
  }, 700);
}

// ---- saving ------------------------------------------------------------------------

function save() {
  try {
    const data = { mode, size: game.size, moves: game.moves, level, human, settings };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Private mode or storage full: the game still works, it just is not kept.
  }
}

function restore() {
  let data;
  try {
    data = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    data = null;
  }
  if (!data) return false;
  settings = { ...DEFAULTS, ...data.settings };
  if (SIZES.indexOf(settings.size) < 0) settings.size = 15;
  mode = data.mode === 'ai' ? 'ai' : 'two';
  level = LEVELS.some((l) => l.level === data.level) ? data.level : 1;
  human = data.human === 'w' ? 'w' : 'b';
  game = Game.from(data.size, data.moves);
  return true;
}

function loadOnline() {
  let d = null;
  try {
    d = JSON.parse(localStorage.getItem(ONLINE_KEY));
  } catch {
    d = null;
  }
  const out = { room: null, game: null, rev: 0, pick: 'r' };
  if (!d || typeof d !== 'object') return out;
  if (d.pick === 'b' || d.pick === 'w') out.pick = d.pick;
  const room = d.room;
  const g = d.game;
  if (
    room && /^\d{4}$/.test(room.code) && (room.role === 'h' || room.role === 'g') && typeof room.id === 'string' &&
    g && Number.isInteger(g.gid) && Array.isArray(g.moves) && g.peer && SIZES.indexOf(g.size) >= 0
  ) {
    out.room = room;
    out.game = g;
    out.rev = Number(d.rev) || 0;
  }
  return out;
}

function saveOnline() {
  if (session) {
    net.game = session.game;
    net.rev = session.rev;
  }
  try {
    localStorage.setItem(ONLINE_KEY, JSON.stringify(net));
  } catch {
    // as above
  }
}

// ---- online room -----------------------------------------------------------------
// Two devices meet through public MQTT relays with a four-digit room code (see net.js), and
// session.js keeps their games in step even when messages are lost.

function randomId() {
  return Math.random().toString(36).slice(2, 10);
}

function resolvePick(pick) {
  if (pick === 'b' || pick === 'w') return pick;
  return Math.random() < 0.5 ? 'b' : 'w';
}

function hostGame() {
  stopThinking();
  if (session) closeRoom();
  save();
  const code = String(1000 + Math.floor(Math.random() * 9000));
  net.room = { code, role: 'h', id: 'h' + randomId(), peerId: null };
  net.game = match.newGame(1, resolvePick(net.pick), settings.size);
  net.rev = 0;
  saveOnline();
  openRoom();
}

function joinGame(code) {
  stopThinking();
  if (session) closeRoom();
  save();
  net.room = { code, role: 'g', id: 'g' + randomId(), peerId: null };
  net.game = match.newGame(0, 'b', settings.size); // game 0: waiting to hear from the host
  net.rev = 0;
  screen = null;
  saveOnline();
  openRoom();
}

function openRoom() {
  closeRoom();
  const room = net.room;
  notice = '';
  clearMarks();
  openedAt = Date.now();
  session = new Session({
    role: room.role,
    game: net.game,
    rev: net.rev,
    send: (msg) => {
      if (relay) relay.send(msg);
    },
    onChange: onSessionChange,
  });
  relay = new Relay({
    code: room.code,
    role: room.role,
    id: room.id,
    onMessage: onNet,
    onStatus: () => render(),
    onUp: () => {
      if (!session) return;
      session.tick();
      session.push();
    },
  });
  const g = session.game;
  const d = online();
  seen = { gid: g.gid, host: g.host, size: g.size, moves: g.moves.slice() };
  shownEnd = d.result ? g.gid + ':' + d.result.reason : '';
  relay.start();
  beat = setInterval(() => {
    if (!session) return;
    session.tick();
    render();
  }, 3000);
  requestWakeLock();
  layout();
  render();
}

function closeRoom() {
  if (beat) clearInterval(beat);
  beat = null;
  if (relay) relay.stop();
  relay = null;
  session = null;
}

function leaveRoom(sayBye) {
  const r = relay;
  if (r && sayBye !== false) r.send({ t: 'bye' });
  relay = null;
  closeRoom();
  if (r) setTimeout(() => r.stop(), 500);
  net.room = null;
  net.game = null;
  net.rev = 0;
  saveOnline();
  if (params.get('join')) history.replaceState(null, '', location.pathname + (SEAT ? `?seat=${SEAT}` : ''));
  // Back to the game on this device.
  screen = null;
  notice = '';
  clearMarks();
  restore();
  releaseWakeLock();
  layout();
  render();
  think();
}

function newGameNote(prev, g, d) {
  if (!prev.gid) return '';
  if (g.host === prev.host && g.moves.length === prev.moves.length - 1 && g.moves.every((u, i) => u === prev.moves[i])) {
    const who = turnAt(g.moves.length);
    return who === d.me ? 'Your stone was taken back.' : 'The other player took back their stone.';
  }
  if (g.host !== prev.host) return `New game: you are ${NAME[d.me]}.`;
  return 'A new game has started.';
}

function onSessionChange(e) {
  if (!e || !e.presence) saveOnline();
  const g = session.game;
  const d = online();
  if (g.gid !== seen.gid) {
    notice = newGameNote(seen, g, d);
    clearMarks();
    if (notice) {
      const shown = notice;
      setTimeout(() => {
        if (notice === shown) {
          notice = '';
          render();
        }
      }, 4000);
    }
  } else if (g.moves.length !== seen.moves.length) {
    notice = '';
    clearMarks();
  }
  if (g.size !== seen.size) layout();
  seen = { gid: g.gid, host: g.host, size: g.size, moves: g.moves.slice() };
  render();
  const end = d.result ? g.gid + ':' + d.result.reason : '';
  if (end && end !== shownEnd) {
    shownEnd = end;
    setTimeout(showResult, 900);
  } else if (!end) shownEnd = '';
}

function onNet(msg) {
  if (!session || !net.room) return;
  const room = net.room;
  if (msg.to && msg.to !== room.id) return;
  if (msg.t === 'full') {
    if (room.role === 'g' && !room.peerId) {
      const code = room.code;
      leaveRoom(false);
      openModal({
        title: 'Room is full',
        body: `<p>Room ${code} already has two players. Check the code on the other device.</p>`,
        buttons: [{ label: 'OK', value: true, primary: true }],
      });
    }
    return;
  }
  if (msg.t === 'bye') {
    if (msg.from === room.peerId) {
      session.lastSeen = 0;
      render();
    }
    return;
  }
  let arrived = false;
  if (room.role === 'h') {
    if (!room.peerId) {
      room.peerId = msg.from;
      arrived = true;
      saveOnline();
    } else if (room.peerId !== msg.from) {
      if (session.peerOnline()) {
        relay.send({ t: 'full', to: msg.from });
        return;
      }
      // Someone else took the empty seat: start them on a fresh game.
      room.peerId = msg.from;
      arrived = true;
      session.peerInst = null;
      session.peerRev = -1;
      const g = session.game;
      if (match.inProgress(g)) session.update(() => match.newGame(g.gid + 1, g.host, g.size));
      saveOnline();
    }
  } else if (room.peerId !== msg.from) {
    room.peerId = msg.from;
    saveOnline();
  }
  session.handle(msg);
  if (arrived) render();
}

function wake() {
  if (relay) relay.wake();
  if (session) {
    session.tick();
    session.push();
  }
}

function act(fn) {
  if (session) session.update((g) => (fn(g, role()) ? undefined : false));
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    }
  } catch {
    wakeLock = null;
  }
}

function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// ---- screens: levels, join keypad, waiting room ------------------------------------------

function screenName() {
  if (!net.room) return screen;
  if (!session) return null;
  if (net.room.role === 'h' && !net.room.peerId) return 'lobby';
  if (net.room.role === 'g' && session.game.gid === 0) return 'lobby';
  return null;
}

function renderScreens() {
  const name = screenName();
  show($('#levels'), name === 'levels');
  show($('#join'), name === 'join');
  show($('#lobby'), name === 'lobby');
  if (name === 'levels') renderLevels();
  if (name === 'join') renderJoin();
  if (name === 'lobby') renderLobby();
}

function stars(r) {
  if (!r.w) return r.l ? `Played ${r.l + r.d}` : '';
  return `Won ${r.w}`;
}

function renderLevels() {
  setHTML(
    $('#level-list'),
    LEVELS.map((l) => {
      const r = recordOf(l.level);
      const on = l.level === levelPick;
      return (
        `<button type="button" class="level${on ? ' on' : ''}" data-level="${l.level}" aria-pressed="${on}">` +
        `<span class="level-n">${l.level}</span><span class="level-text"><span class="level-name">${esc(l.name)}</span>` +
        `<span class="level-blurb">${esc(l.blurb)}</span></span><span class="level-rec">${stars(r)}</span></button>`
      );
    }).join(''),
  );
  const colors = [
    ['b', 'Black (go first)'],
    ['w', 'White'],
  ];
  setHTML(
    $('#level-color'),
    colors.map(([v, t]) => `<button type="button" data-color="${v}" aria-pressed="${colorPick === v}"${colorPick === v ? ' class="on"' : ''}>${t}</button>`).join(''),
  );
}

function renderJoin() {
  let boxes = '';
  for (let k = 0; k < 4; k++) boxes += `<span class="digit">${joinCode[k] || ''}</span>`;
  setHTML($('#code-boxes'), boxes);
  const go = $('[data-key="join"]');
  if (go) go.disabled = joinCode.length !== 4;
}

function renderLobby() {
  const room = net.room;
  const host = room.role === 'h';
  show($('#lobby-host'), host);
  show($('#lobby-guest'), !host);
  const up = relay && relay.up() > 0;
  if (host) {
    setText($('#lobby-url'), location.host + location.pathname.replace(/index\.html$/, ''));
    setText($('#lobby-code'), room.code);
    const picks = [
      ['b', 'Black (first)'],
      ['w', 'White'],
      ['r', 'Random'],
    ];
    setHTML(
      $('#lobby-pick'),
      picks.map(([v, t]) => `<button type="button" data-pick-color="${v}" aria-pressed="${net.pick === v}"${net.pick === v ? ' class="on"' : ''}>${t}</button>`).join(''),
    );
    const size = session.game.size;
    setHTML(
      $('#lobby-size'),
      SIZES.map((s) => `<button type="button" data-pick-size="${s}" aria-pressed="${size === s}"${size === s ? ' class="on"' : ''}>${s} × ${s}</button>`).join(''),
    );
    setText($('#lobby-status'), up ? 'Waiting for the other player…' : 'Opening the room…');
    return;
  }
  setText($('#guest-code'), room.code);
  const slow = Date.now() - openedAt > 12000;
  setText(
    $('#lobby-status'),
    !up ? 'Connecting…' : slow ? `Nobody is hosting room ${room.code} yet. Check the code on the other device.` : 'Looking for the other player…',
  );
}

function pickColor(pick) {
  if (!session || role() !== 'h') return;
  net.pick = pick;
  const host = resolvePick(pick);
  session.update((g) => match.newGame(g.gid, host, g.size));
}

function pickSize(size) {
  if (!session || role() !== 'h') return;
  settings.size = size;
  save();
  session.update((g) => match.newGame(g.gid, g.host, size));
}

function buildKeypad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'join'];
  $('#keypad').innerHTML = keys
    .map((k) => {
      const text = k === 'del' ? 'Delete' : k === 'join' ? 'Join' : k;
      return `<button type="button" data-key="${k}"${k === 'join' ? ' class="primary"' : ''}>${text}</button>`;
    })
    .join('');
}

function pressKey(k) {
  if (k === 'del') joinCode = joinCode.slice(0, -1);
  else if (k === 'join') {
    if (joinCode.length === 4) {
      const code = joinCode;
      joinCode = '';
      joinGame(code);
      return;
    }
  } else if (joinCode.length < 4) joinCode += k;
  render();
}

function openLevels() {
  levelPick = level;
  colorPick = human;
  screen = 'levels';
  render();
}

// ---- modal --------------------------------------------------------------------------

let modalDone = null;

function isModalOpen() {
  return !$('#modal').hidden;
}

function openModal({ title, body = '', buttons = [], rotate = false, onClick = null, place = '' }) {
  if (modalDone) closeModal(null);
  const modal = $('#modal');
  setText($('#modal-title'), title);
  $('.modal-body', modal).innerHTML = body;
  $('.modal-buttons', modal).innerHTML = buttons
    .map((b, i) => `<button type="button" data-index="${i}"${b.primary ? ' class="primary"' : ''}>${b.label}</button>`)
    .join('');
  modal.classList.toggle('rot', rotate);
  modal.classList.toggle('at-top', place === 'top');
  modal.classList.toggle('at-bottom', place === 'bottom');
  modal.hidden = false;
  return new Promise((resolve) => {
    modalDone = { resolve, buttons, onClick };
  });
}

function closeModal(value) {
  const modal = $('#modal');
  modal.hidden = true;
  $('.modal-body', modal).innerHTML = '';
  const done = modalDone;
  modalDone = null;
  if (done) done.resolve(value);
}

function onModalClick(event) {
  if (!modalDone) return;
  if (event.target === $('#modal')) {
    closeModal(null);
    return;
  }
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.index !== undefined) {
    closeModal(modalDone.buttons[Number(button.dataset.index)].value);
    return;
  }
  if (modalDone.onClick) modalDone.onClick(button);
}

function sizeSeg() {
  return SIZES.map(
    (s) => `<button type="button" data-size="${s}" aria-pressed="${settings.size === s}"${settings.size === s ? ' class="on"' : ''}>${s} × ${s}</button>`,
  ).join('');
}

async function chooseNewGame() {
  const body =
    `<div class="setting"><span class="setting-label">Board</span><div class="seg">${sizeSeg()}</div>` +
    `<span class="setting-note">9 × 9 is quick and good for little ones; 15 × 15 is the usual board.</span></div>` +
    '<div class="menu-list">' +
    '<button type="button" data-pick="ai">Play the computer</button>' +
    '<button type="button" data-pick="two">Two players on this tablet</button>' +
    '<button type="button" data-pick="host">Host an online game</button>' +
    '<button type="button" data-pick="join">Join an online game</button>' +
    '</div>';
  const pick = await openModal({
    title: 'New game',
    body,
    buttons: [{ label: 'Cancel', value: null }],
    onClick: (btn) => {
      if (btn.dataset.size) {
        settings.size = Number(btn.dataset.size);
        save();
        for (const b of document.querySelectorAll('#modal [data-size]')) {
          const on = b.dataset.size === String(settings.size);
          toggle(b, 'on', on);
          b.setAttribute('aria-pressed', String(on));
        }
      } else if (btn.dataset.pick) closeModal(btn.dataset.pick);
    },
  });
  if (pick === 'ai') openLevels();
  else if (pick === 'two') startLocal('two');
  else if (pick === 'host') hostGame();
  else if (pick === 'join') {
    joinCode = '';
    screen = 'join';
    render();
  }
}

async function onlineNew() {
  const leave = await openModal({
    title: 'Leave the online game?',
    body: '<p>You will go back to the game on this tablet. The room closes for you, and the other player sees you have gone.</p>',
    buttons: [
      { label: 'Leave', value: true, primary: true },
      { label: 'Stay', value: false },
    ],
  });
  if (leave) {
    leaveRoom();
    chooseNewGame();
  }
}

async function onlineResign() {
  const yes = await openModal({
    title: 'Resign?',
    body: '<p>The other player wins this game.</p>',
    buttons: [
      { label: 'Resign', value: true, primary: true },
      { label: 'Keep playing', value: false },
    ],
  });
  if (yes) act(match.resign);
}

function seg(key, options) {
  return options
    .map(([v, t]) => {
      const on = settings[key] === v;
      return `<button type="button" data-setting="${key}" data-value="${v}" aria-pressed="${on}"${on ? ' class="on"' : ''}>${t}</button>`;
    })
    .join('');
}

function menuHTML() {
  const rows = [];
  const setting = (title, key, options, note) =>
    rows.push(`<div class="setting"><span class="setting-label">${title}</span><div class="seg">${seg(key, options)}</div>${note ? `<span class="setting-note">${note}</span>` : ''}</div>`);
  setting('Put a stone down with', 'place', [['tap', 'One tap'], ['confirm', 'Two taps']], 'Two taps: the first shows where the stone will go, the second puts it there.');
  setting('Helpers', 'helpers', [['off', 'Off'], ['five', 'Fives'], ['three', 'Fives and threes']], 'Rings show where someone can make five next, or (with threes) stretch an open three.');
  if (!session && mode === 'two') setting('Two players', 'view', [['fixed', 'Side by side'], ['table', 'Face to face']], 'Face to face turns White’s name round for a tablet lying flat between you.');
  setting('Numbers on stones', 'numbers', [[false, 'Off'], [true, 'On']]);
  setting('Letters and numbers round the board', 'coords', [[true, 'On'], [false, 'Off']]);
  return (
    rows.join('') +
    '<div class="menu-actions">' +
    '<button type="button" data-menu="rules">How to play</button>' +
    '<button type="button" data-menu="flash">Clear ghosting</button>' +
    '</div>'
  );
}

function openMenu() {
  openModal({
    title: 'Menu',
    body: menuHTML(),
    buttons: [{ label: 'Done', value: null, primary: true }],
    onClick: (btn) => {
      if (btn.dataset.setting) {
        const key = btn.dataset.setting;
        const raw = btn.dataset.value;
        settings[key] = raw === 'true' ? true : raw === 'false' ? false : raw;
        if (key !== 'place') pending = -1;
        save();
        if (key === 'coords') {
          built = '';
          layout();
        }
        render();
        $('#modal .modal-body').innerHTML = menuHTML();
      } else if (btn.dataset.menu === 'rules') {
        closeModal(null);
        showRules();
      } else if (btn.dataset.menu === 'flash') {
        closeModal(null);
        flashScreen();
      }
    },
  });
}

function showRules() {
  openModal({
    title: 'How to play',
    body:
      '<p><b>Get five in a row.</b> Take turns putting one stone on a point where the lines cross. Black goes first.</p>' +
      '<p>The first to make a line of five stones of their colour wins: across, up and down, or slanting. Stones never move and are never taken.</p>' +
      '<p><b>Block!</b> When the other side has three or four in a row with space at the ends, put a stone at the end of their line.</p>' +
      '<p><b>Tricks:</b> a four and an open three at the same time (a "four-three") cannot both be blocked.</p>' +
      '<p>In China this game is called 五子棋, wǔzǐqí: "five-stone chess".</p>',
    buttons: [{ label: 'OK', value: null, primary: true }],
  });
}

// Briefly paint the screen black then white so the e-ink panel does a full
// refresh and drops ghost images.
function flashScreen() {
  const flash = $('#flash');
  flash.className = '';
  flash.hidden = false;
  setTimeout(() => {
    flash.className = 'white';
    setTimeout(() => {
      flash.hidden = true;
    }, 250);
  }, 250);
}

// ---- wiring ---------------------------------------------------------------------

function onControl(action) {
  if (isModalOpen()) return;
  switch (action) {
    case 'undo':
      undo();
      break;
    case 'hint':
      getHint();
      break;
    case 'resign':
      onlineResign();
      break;
    case 'new':
      if (session) onlineNew();
      else chooseNewGame();
      break;
    case 'menu':
      openMenu();
      break;
  }
}

function onInfoButton(id) {
  if (id === 'again') again();
  else if (id === 'rematch') act(match.askRematch);
}

function onScreenClick(btn) {
  if (btn.dataset.key) pressKey(btn.dataset.key);
  else if (btn.dataset.pickColor) pickColor(btn.dataset.pickColor);
  else if (btn.dataset.pickSize) pickSize(Number(btn.dataset.pickSize));
  else if (btn.dataset.level) {
    levelPick = Number(btn.dataset.level);
    render();
  } else if (btn.dataset.color) {
    colorPick = btn.dataset.color;
    render();
  } else if (btn.dataset.go === 'back') {
    screen = null;
    render();
  } else if (btn.dataset.go === 'start-ai') {
    screen = null;
    startLocal('ai', { level: levelPick, human: colorPick });
  } else if (btn.dataset.go === 'leave') leaveRoom();
}

function onKey(e) {
  if (e.key === 'Escape' && isModalOpen()) {
    closeModal(null);
    return;
  }
  if (isModalOpen()) return;
  const name = screenName();
  if (name === 'join') {
    if (/^\d$/.test(e.key)) pressKey(e.key);
    else if (e.key === 'Backspace') pressKey('del');
    else if (e.key === 'Enter') pressKey('join');
    else if (e.key === 'Escape') {
      screen = null;
      render();
    }
  } else if (name === 'levels' && e.key === 'Escape') {
    screen = null;
    render();
  }
}

function init() {
  buildKeypad();
  const had = restore();

  $('#board').addEventListener('click', (e) => {
    const pt = e.target.closest('.pt');
    if (pt) tapPoint(Number(pt.dataset.i));
  });
  $('#controls').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) onControl(btn.dataset.action);
  });
  $('#info').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || isModalOpen()) return;
    if (btn.id === 'replay') replayLast();
    else if (btn.dataset.info) onInfoButton(btn.dataset.info);
  });
  for (const el of document.querySelectorAll('.screen')) {
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn && !isModalOpen()) onScreenClick(btn);
    });
  }
  $('#modal').addEventListener('click', onModalClick);
  document.addEventListener('keydown', onKey);

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      layout();
      render();
    }, 120);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
    else if (session) {
      wake();
      requestWakeLock();
      render();
    }
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', wake);

  const join = (params.get('join') || '').replace(/\D/g, '').slice(0, 4);
  if (net.room) {
    if (join.length === 4 && join !== net.room.code && net.room.role === 'g') joinGame(join);
    else openRoom();
  } else if (join.length === 4) joinGame(join);
  else {
    layout();
    render();
    if (!had) chooseNewGame();
  }
  layout();
  render();
  warmUp();
  think();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
