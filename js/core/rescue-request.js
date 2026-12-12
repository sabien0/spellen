// Runs the Spider rescue search in a worker of its own, so it can be stopped at any time.
// Returns a function that stops the search; after that neither callback is called.
export function requestRescue(positions, onResult, onError) {
  const worker = new Worker(new URL('./rescue-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { worker.terminate(); onResult(e.data.result); };
  worker.onerror = () => { worker.terminate(); onError(); };
  worker.postMessage(positions);
  return () => {
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  };
}
