// The balance check (design §14, Balance): `npm run balance -- [--seeds 20] [--players steady,spreadsheets,fast]
// [--workers N] [--json file]`. It plays every run of `balance-check.ts` over several processes (half the cores unless
// told), prints its progress and how long it took, then one row per target. It exits 1 when a must misses.
// `--json` writes the runs and the rows to a file.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runnerImport } from 'vite';
import { runJobs, serveJobs } from './pool.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = async (path) => (await runnerImport(join(root, path), { configFile: false, logLevel: 'error' })).module;
const check = () => load('scripts/balance-check.ts');

if (process.env.BALANCE_CHECK_WORKER) {
  serveJobs((await check()).simulateBalance);
} else {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string', default: '20' },
      players: { type: 'string' },
      workers: { type: 'string', default: String(Math.max(1, Math.floor(availableParallelism() / 2))) },
      json: { type: 'string' },
    },
  });
  const { BALANCE_PLAYERS, checkFails, report, verdicts } = await check();
  const { HOME_PORTS } = await load('src/rules/world.ts');
  const seeds = Number(values.seeds);
  const players = values.players?.split(',') ?? BALANCE_PLAYERS;
  const jobs = players.flatMap((player) =>
    HOME_PORTS.flatMap((port) => Array.from({ length: seeds }, (_, i) => ({ player, port, seed: i + 1 }))));
  const runs = await runJobs(import.meta.url, 'BALANCE_CHECK_WORKER', jobs, { workers: Number(values.workers) });
  // Runs finish in any order; sorted, the same check writes the same file.
  const key = (r) => `${players.indexOf(r.player)} ${HOME_PORTS.indexOf(r.port)} ${String(r.seed).padStart(6, '0')}`;
  runs.sort((a, b) => key(a).localeCompare(key(b)));
  const rows = verdicts(runs);
  if (values.json) writeFileSync(values.json, `${JSON.stringify({ seeds, players, runs, rows })}\n`);
  console.log(`\n${report(runs, rows)}`);
  if (checkFails(rows)) process.exitCode = 1;
}
