import { reconcileCartCleanup } from "./orders.service.js";

export function startCartCleanupWorker(intervalMs = 30_000) {
  let running = null;
  const run = () => {
    if (!running) running = reconcileCartCleanup()
      .catch((err) => console.error("[cart cleanup worker]", err.message))
      .finally(() => { running = null; });
    return running;
  };
  const timer = setInterval(run, intervalMs);
  timer.unref();
  run();
  return async () => { clearInterval(timer); await running; };
}
