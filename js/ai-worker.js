// Runs the computer players' thinking off the main thread, so the page stays responsive while
// the stronger levels read ahead. Requests and answers are plain data (see runRequest in ai.js).
import { runRequest } from './ai.js';

self.onmessage = (event) => {
  const { id, req } = event.data;
  try {
    self.postMessage({ id, res: runRequest(req) });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};

self.postMessage({ ready: true });
