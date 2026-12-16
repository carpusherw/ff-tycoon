// The survival check for market events: `npm run simulate-events -- [--seeds 200] [--players steady,sensible,blunt]
// [--workers N] [--out results.jsonl]`. It plays every run of `simulate-events.ts` over several processes (half the
// cores unless told), prints its progress and how long it took, then the report.
//
// `--out` writes each run as a line as soon as it ends, after a first line naming the check; run the same command
// again after a stop and it plays only what is missing. `--from results.jsonl` prints the report of a saved check, and
// warns when the check was stopped before all its runs were played.
// After a change to `B.events`, `--with earlier.jsonl` plays only the events-on runs and takes the events-off ones from
// the earlier check, which refuses unless that check played the same game and players and holds every run needed.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = async (path) => (await runnerImport(join(root, path), { configFile: false, logLevel: 'error' })).module;
const sim = () => load('scripts/simulate-events.ts');

/**
 * What a run's outcome rests on, as two hashes. `off` covers every file a run is played and measured by (each one
 * `simulate-events.ts` imports, itself included, balance.ts aside) and every number but the events': an events-off run
 * changes only when they do. `on` adds the events' numbers.
 */
async function fingerprints(B) {
  const { sourcesOf } = await load('scripts/check-sources.ts');
  const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : undefined);
  const files = sourcesOf('scripts/simulate-events.ts', read).filter((f) => f !== 'src/rules/balance.ts').sort();
  const hash = (...parts) => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);
  const { events, ...rest } = B;
  const off = hash(...files.map((f) => `${f}\0${read(f)}`), JSON.stringify(rest));
  return { off, on: hash(off, JSON.stringify(events)) };
}

/** A saved check: its first line names it, every other line is a run. */
function loadCheck(file) {
  const [head, ...lines] = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '');
  return { meta: JSON.parse(head), results: lines.map((l) => JSON.parse(l)) };
}

const fail = (msg) => {
  console.error(`simulate-events: ${msg}`);
  process.exit(1);
};

if (process.env.SIMULATE_EVENTS_WORKER) {
  const { simulate } = await sim();
  process.on('message', (job) => process.send(simulate(job)));
  process.send('ready');
} else {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string', default: '200' },
      players: { type: 'string' },
      workers: { type: 'string', default: String(Math.max(1, Math.floor(availableParallelism() / 2))) },
      out: { type: 'string' },
      from: { type: 'string' },
      with: { type: 'string' },
    },
  });
  const { B, jobKey, jobsFor, offJobsFor, report, MAIN_PLAYERS } = await sim();
  let results;
  if (values.from) {
    const { meta, results: saved } = loadCheck(values.from);
    results = saved;
    // A check that was stopped holds only some of its runs; its report is of those alone.
    const { missingRuns } = await load('scripts/check-sources.ts');
    const expected = jobsFor(meta.seeds, meta.players);
    const missing = missingRuns(expected, saved, jobKey);
    if (missing > 0) {
      console.warn(
        `simulate-events: ${values.from} is incomplete: it lacks ${missing} of the ${expected.length} runs of its check, ` +
          'so the report below covers only the runs it holds. Run the check again with --out naming this file to finish it.',
      );
    }
  } else {
    const seeds = Number(values.seeds);
    const players = values.players?.split(',') ?? MAIN_PLAYERS;
    const prints = await fingerprints(B);
    // The events-off runs of an earlier check, if it played the same game and players and holds all of them.
    let earlier = [];
    if (values.with) {
      const { meta, results: saved } = loadCheck(values.with);
      if (meta.off !== prints.off) fail(`${values.with} played other rules or players; its runs don't apply`);
      const have = new Map(saved.filter((r) => !r.events).map((r) => [jobKey(r), r]));
      const needed = offJobsFor(seeds, players);
      const missing = needed.filter((j) => !have.has(jobKey(j)));
      if (missing.length > 0) fail(`${values.with} lacks ${missing.length} of the ${needed.length} events-off runs`);
      earlier = needed.map((j) => have.get(jobKey(j)));
    }
    const meta = { ...prints, seeds, players };
    // A stopped check carries on where it stopped: the runs it saved are not played again.
    const done = new Map();
    if (values.out && existsSync(values.out)) {
      const saved = loadCheck(values.out);
      if (JSON.stringify(saved.meta) !== JSON.stringify(meta)) fail(`${values.out} holds another check; name another`);
      for (const r of saved.results) done.set(jobKey(r), r);
      console.log(`${done.size} runs already in ${values.out}`);
    } else if (values.out) {
      // The events-off runs taken from the earlier check go in too, so the file holds the whole check.
      writeFileSync(values.out, [meta, ...earlier].map((x) => `${JSON.stringify(x)}\n`).join(''));
      for (const r of earlier) done.set(jobKey(r), r);
    }
    const jobs = jobsFor(seeds, players, values.with !== undefined).filter((j) => !done.has(jobKey(j)));
    // Bankrupt runs end early, so the slow full runs are spread best by handing out one job at a time.
    const queue = [...jobs];
    const fresh = [];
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
          fresh.push(msg);
          if (values.out) appendFileSync(values.out, `${JSON.stringify(msg)}\n`);
          if (fresh.length % 50 === 0 || fresh.length === jobs.length) {
            const left = ((Date.now() - started) / fresh.length) * (jobs.length - fresh.length) / 1000;
            console.log(`${fresh.length}/${jobs.length} runs, ${elapsed()}, about ${left.toFixed(0)} s left`);
          }
        }
        next();
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`a worker exited with ${code}`))));
    })));
    console.log(`Done: ${jobs.length} runs in ${elapsed()}`);
    results = [...done.values(), ...fresh, ...earlier.filter((r) => !done.has(jobKey(r)))];
  }
  console.log(`\n${report(results)}`);
}
