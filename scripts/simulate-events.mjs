// The survival check for market events: `npm run simulate-events -- [--seeds 200] [--players steady,steadyKeeps]
// [--workers N] [--out results.json]`. It plays every run of `simulate-events.ts` over several processes, prints its
// progress and how long it took, then the report. `--from results.json` prints the report of a saved check again.
// After a change to `B.events`, `--with earlier.json` plays only the events-on runs and takes the events-off ones from
// the earlier check, which the change can't have touched.
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sim = async () =>
  (await runnerImport(join(root, 'scripts/simulate-events.ts'), { configFile: false, logLevel: 'error' })).module;

if (process.env.SIMULATE_EVENTS_WORKER) {
  const { simulate } = await sim();
  process.on('message', (job) => process.send(simulate(job)));
  process.send('ready');
} else {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string', default: '200' },
      players: { type: 'string' },
      workers: { type: 'string', default: String(Math.max(1, availableParallelism() - 2)) },
      out: { type: 'string' },
      from: { type: 'string' },
      with: { type: 'string' },
    },
  });
  const { jobsFor, report } = await sim();
  let results;
  if (values.from) {
    results = JSON.parse(readFileSync(values.from, 'utf8'));
  } else {
    const earlier = values.with ? JSON.parse(readFileSync(values.with, 'utf8')).filter((r) => !r.events) : [];
    const jobs = jobsFor(Number(values.seeds), values.players?.split(','), earlier.length > 0);
    // Bankrupt runs end early, so the slow full runs are spread best by handing out one job at a time.
    const queue = [...jobs];
    results = [];
    const started = Date.now();
    const elapsed = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
    const workers = Math.min(Number(values.workers), jobs.length);
    console.log(`${jobs.length} runs on ${workers} processes`);
    await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
      const child = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, SIMULATE_EVENTS_WORKER: '1' } });
      const next = () => {
        const job = queue.shift();
        if (job) child.send(job);
        else child.disconnect();
      };
      child.on('message', (msg) => {
        if (msg !== 'ready') {
          results.push(msg);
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
    results.push(...earlier);
    if (values.out) writeFileSync(values.out, JSON.stringify(results));
  }
  console.log(`\n${report(results)}`);
}
