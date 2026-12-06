// Scanning hub simulator: uploads answer-sheet images the way a hub on a bad network would.
//
//   node --import tsx src/simulators/scanningHub/main.ts --limit 1000 --batch-size 200 \
//        --break-after 120 --duplicate --unreadable 0.02 --corrupt 3 --seed parikshahub
//
// --break-after K   the first batch's connection "drops" after K sheets; the hub then asks the server
//                   what arrived and resumes with only the missing sheets
// --duplicate       afterwards, the first batch is uploaded again in full (as another hub would)
// --unreadable P    share of sheets the machine cannot read
// --corrupt N       the first N sheets are garbage bytes (corrupt images)
import { parseArgs } from 'node:util';
import { config } from '../../shared/config';
import { encodeSheetImage } from '../../services/scoring/domain/sheetImage';
import { demoSheet, prng } from './demoExam';

const { values: args } = parseArgs({
  options: {
    limit: { type: 'string', default: '1000' },
    'batch-size': { type: 'string', default: '200' },
    'break-after': { type: 'string', default: '0' },
    duplicate: { type: 'boolean', default: false },
    unreadable: { type: 'string', default: '0' },
    corrupt: { type: 'string', default: '0' },
    seed: { type: 'string', default: 'parikshahub' },
    gateway: { type: 'string', default: process.env.GATEWAY_URL ?? 'http://localhost:8080' },
    scoring: { type: 'string', default: process.env.SCORING_URL ?? 'http://localhost:4005' },
    password: { type: 'string', default: process.env.DEMO_STAFF_PASSWORD ?? 'Demo@12345' },
  },
});

const PARALLEL = 8;

async function json(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  const api = `${args.gateway}/api`;
  const { token } = await json(await fetch(`${api}/auth/staff/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'hub1', password: args.password }),
  }));
  const auth = { authorization: `Bearer ${token}` };

  // Who sat which shift (test-only roster endpoint, reached on the internal network).
  const roster: { applicationId: string; shift: number }[] = await json(await fetch(
    `${args.scoring}/__test/roster?limit=${args.limit}`, { headers: { 'x-internal-token': config.internalToken } }));

  const rand = prng(`${args.seed}:hub`);
  const unreadableShare = Number(args.unreadable);
  const corrupt = Number(args.corrupt);
  const sheets = roster.map((c, i) => ({
    sheetId: `SH-${c.applicationId}`,
    bytes: i < corrupt
      ? Buffer.from(`garbage-${i}-${'x'.repeat(50)}`)
      : encodeSheetImage(demoSheet(c.applicationId, c.shift, rand() >= unreadableShare, args.seed)),
  }));

  const size = Number(args['batch-size']);
  const batches = Array.from({ length: Math.ceil(sheets.length / size) }, (_, b) => ({
    id: `B-${args.seed}-${b + 1}`, sheets: sheets.slice(b * size, (b + 1) * size),
  }));
  const tally = { stored: 0, duplicates: 0, resumedBatches: 0 };

  const uploadAll = async (batchId: string, list: typeof sheets, stopAfter = Infinity) => {
    let sent = 0;
    for (let i = 0; i < list.length && sent < stopAfter; i += PARALLEL) {
      const group = list.slice(i, Math.min(i + PARALLEL, i + (stopAfter - sent)));
      const outcomes = await Promise.all(group.map(async (s) => (await json(await fetch(
        `${api}/scanning/batches/${batchId}/sheets/${s.sheetId}`,
        { method: 'PUT', headers: { ...auth, 'content-type': 'application/octet-stream' }, body: new Uint8Array(s.bytes) },
      ))).outcome as string));
      for (const o of outcomes) o === 'STORED' ? tally.stored++ : tally.duplicates++;
      sent += group.length;
    }
  };

  for (const [index, batch] of batches.entries()) {
    await json(await fetch(`${api}/scanning/batches`, {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ batchId: batch.id, expected: batch.sheets.length }),
    }));
    const breakAfter = index === 0 ? Number(args['break-after']) : 0;
    if (breakAfter > 0) {
      await uploadAll(batch.id, batch.sheets, breakAfter);
      console.log(`batch ${batch.id}: connection dropped after ${breakAfter} sheets, resuming`);
      tally.resumedBatches++;
    }
    // Resume: ask what the server already has, send only the rest.
    const status = await json(await fetch(`${api}/scanning/batches/${batch.id}`, { headers: auth }));
    const have = new Set<string>(status.received);
    await uploadAll(batch.id, batch.sheets.filter((s) => !have.has(s.sheetId)));
  }

  if (args.duplicate && batches[0]) {
    console.log(`re-uploading batch ${batches[0].id} in full (duplicate)`);
    await uploadAll(batches[0].id, batches[0].sheets);
  }
  console.log(JSON.stringify({ sheets: sheets.length, batches: batches.length, ...tally }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
