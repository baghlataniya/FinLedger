
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { createApp } from './src/app.js';

const schema = 'bench_' + randomUUID().replaceAll('-', '');
const admin = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

let pool, server;

try {
  await admin.query(`CREATE SCHEMA ${schema}`);

  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    options: `-c search_path=${schema}`,
    max: 10
  });

  for (const file of [
    'schema.sql',
    'migrations/001_ledger_integrity.sql'
  ]) {
    await pool.query(
      await readFile(new URL(file, import.meta.url), 'utf8')
    );
  }

  server = createApp(pool, {
    limiter: (req, res, next) => next()
  }).listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const url = `http://127.0.0.1:${server.address().port}/api/transfers`;

  async function run(label, count, concurrency) {
    let next = 0;
    let success = 0;

    const times = [];
    const errors = {};
    const start = performance.now();

    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (next < count) {
          next++;
          const t = performance.now();

          try {
            const r = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': randomUUID()
              },
              body: JSON.stringify({
                sender: 'alice',
                recipient: 'bob',
                amount: 1
              }),
              signal: AbortSignal.timeout(30000)
            });

            await r.text();

            if (r.status === 201) {
              success++;
            } else {
              errors[r.status] = (errors[r.status] || 0) + 1;
            }
          } catch (e) {
            errors[e.name] = (errors[e.name] || 0) + 1;
          } finally {
            times.push(performance.now() - t);
          }
        }
      })
    );

    const seconds = (performance.now() - start) / 1000;
    times.sort((a, b) => a - b);

    return {
      load: label,
      requests: count,
      concurrency,
      successful: success,
      TPS: +(success / seconds).toFixed(2),
      avg_ms: +(times.reduce((a, b) => a + b, 0) / count).toFixed(2),
      p95_ms: +times[Math.ceil(count * 0.95) - 1].toFixed(2),
      error_pct: +((count - success) / count * 100).toFixed(2),
      errors: JSON.stringify(errors)
    };
  }

  console.log('Warmup:', await run('warmup', 20, 5));

  const results = [];

  for (const [label, n, c] of [
    ['Light', 100, 10],
    ['Medium', 500, 25],
    ['Heavy', 1000, 50]
  ]) {
    results.push(await run(label, n, c));
  }

  console.table(results);

  console.log(
    'Final ledger:',
    (await pool.query(
      'SELECT count(*) AS entries, sum(delta) AS net_delta FROM ledger'
    )).rows[0]
  );

  console.log(
    'Final wallets:',
    (await pool.query(
      'SELECT * FROM wallets ORDER BY id'
    )).rows
  );

} finally {
  try {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }

    if (pool) await pool.end();
  } finally {
    try {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
}
