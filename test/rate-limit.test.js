const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { MemoryStore } = require('express-rate-limit');
const { createRateLimiter } = require('../src/rate-limit');

test('limits requests per authenticated identity and returns 429 when exceeded', async (t) => {
  const app = express();
  app.use((req, res, next) => {
    req.user = { sub: req.get('x-user') };
    next();
  });
  app.use(
    createRateLimiter({
      limit: 2,
      windowSeconds: 60,
      identity: 'user',
      store: new MemoryStore(),
    }),
  );
  app.get('/', (req, res) => res.json({ status: 'ok' }));

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const request = (user) =>
    fetch(url, { headers: { 'x-user': user } });

  assert.equal((await request('customer-1')).status, 200);
  assert.equal((await request('customer-1')).status, 200);
  assert.equal((await request('customer-1')).status, 429);
  assert.equal((await request('customer-2')).status, 200);
});
