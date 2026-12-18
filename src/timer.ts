// Chrome slows page timers to once a second, then once a minute, when the tab is hidden.
// Worker timers are exempt, so the Bluetooth connection stays alive in the background.
const source = "onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms)";
let worker: Worker | undefined;
let nextId = 0;
const waiting = new Map<number, () => void>();

export function sleep(ms: number): Promise<void> {
  if (!worker) {
    worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
    worker.onmessage = ({ data: id }) => {
      waiting.get(id)?.();
      waiting.delete(id);
    };
  }
  return new Promise((resolve) => {
    waiting.set(++nextId, resolve);
    worker!.postMessage([nextId, ms]);
  });
}
