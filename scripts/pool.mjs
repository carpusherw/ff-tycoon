// The process pool behind the long checks (`simulate-events.mjs`, `balance-check.mjs`): a check's script forks
// itself as workers, each told apart by an environment variable, and hands them its runs.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Plays `jobs` over `workers` processes, each running `scriptUrl` with `workerEnvName` set, which calls `serveJobs`.
 * Bankrupt runs end early, so the slow full runs are spread best by handing out one job at a time. Prints the
 * progress every 50 runs and how long it took; `onResult` sees each result as it comes. Resolves with the results,
 * in the order they finished.
 */
export async function runJobs(scriptUrl, workerEnvName, jobs, { workers, onResult }) {
  const queue = [...jobs];
  const results = [];
  const started = Date.now();
  const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
  const count = Math.min(workers, jobs.length);
  console.log(`${jobs.length} runs on ${count} processes`);
  await Promise.all(Array.from({ length: count }, () => new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(scriptUrl), [], { env: { ...process.env, [workerEnvName]: '1' } });
    const next = () => {
      const job = queue.shift();
      if (job) child.send(job);
      else child.disconnect();
    };
    child.on('message', (msg) => {
      if (msg !== 'ready') {
        results.push(msg);
        onResult?.(msg);
        if (results.length % 50 === 0 || results.length === jobs.length) {
          const left = ((Date.now() - started) / results.length) * (jobs.length - results.length) / 1000;
          console.log(`${results.length}/${jobs.length} runs, ${elapsed()}, about ${left.toFixed(0)} s left`);
        }
      }
      next();
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`a worker exited with ${code}`))));
  })));
  console.log(`Done: ${jobs.length} runs in ${elapsed()}`);
  return results;
}

/** A worker's side: plays each job it is handed with `play` and sends back the result. */
export function serveJobs(play) {
  process.on('message', (job) => process.send(play(job)));
  process.send('ready');
}
