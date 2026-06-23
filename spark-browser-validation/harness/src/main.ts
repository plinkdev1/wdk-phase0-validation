// Spawns the wallet worklet, renders its stepwise result, and parks it on
// window.__RESULT__ for Playwright to read. document.title flips to a
// terminal state (DONE/ERROR) so the capture script can poll deterministically.
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const out = document.getElementById('out')!;

worker.onmessage = (e) => {
  (window as any).__RESULT__ = e.data;
  out.textContent = JSON.stringify(e.data, null, 2);
  document.title = 'DONE';
};
worker.onerror = (e) => {
  const payload = { fatalWorkerError: String((e as any).message || e), filename: (e as any).filename, lineno: (e as any).lineno };
  (window as any).__RESULT__ = payload;
  out.textContent = 'FATAL WORKER ERROR:\n' + JSON.stringify(payload, null, 2);
  document.title = 'ERROR';
};

worker.postMessage('go');
