// Asks the AI for a move or a hint: in a Web Worker when the browser can run module workers, on
// the main thread otherwise (older e-reader browsers), with the same answers either way.
import { runRequest } from './ai.js';

let worker = null;
let ready = false;
let broken = typeof Worker === 'undefined';
let nextId = 1;
const pending = new Map();

function local(req) {
  return new Promise((resolve) => {
    // Let the page paint "thinking…" before the main thread gets busy.
    setTimeout(() => {
      let res = null;
      try {
        res = runRequest(req);
      } catch (e) {
        res = null;
      }
      resolve(res);
    }, 60);
  });
}

function giveUpOnWorker() {
  broken = true;
  if (worker) worker.terminate();
  worker = null;
  const waiting = Array.from(pending.values());
  pending.clear();
  for (const p of waiting) local(p.req).then(p.resolve);
}

function getWorker() {
  if (broken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
  } catch (e) {
    broken = true;
    return null;
  }
  worker.onmessage = (event) => {
    const msg = event.data || {};
    if (msg.ready) {
      ready = true;
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) local(p.req).then(p.resolve);
    else p.resolve(msg.res);
  };
  worker.onerror = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    giveUpOnWorker();
  };
  return worker;
}

/** Start the worker early so the first move is not slowed by loading it. */
export function warmUp() {
  getWorker();
}

/** The AI's answer to a request (see runRequest in ai.js); resolves null if it failed. */
export function ask(req) {
  const w = getWorker();
  if (!w) return local(req);
  return new Promise((resolve) => {
    const id = nextId++;
    // If the worker never answers (a browser that loads it but cannot run it), think here instead.
    const timer = setTimeout(
      () => {
        if (!pending.has(id)) return;
        pending.delete(id);
        if (!ready) giveUpOnWorker();
        local(req).then(resolve);
      },
      ready ? 20000 : 8000,
    );
    pending.set(id, { req, resolve, timer });
    w.postMessage({ id, req });
  });
}
