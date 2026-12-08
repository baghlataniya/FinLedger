const test = require('node:test');
const assert = require('node:assert/strict');
const { publishBatch } = require('../src/outbox-worker');
const { CircuitBreaker } = require('../src/resilience');

test('retries publishing and marks an outbox event delivered with its claim token', async () => {
  const clientQueries = [];
  const poolQueries = [];
  let sends = 0;
  const event = {
    id: 'event-1',
    aggregate_id: 'payment-1',
    event_type: 'payment.settled',
    payload: { id: 'payment-1' },
    attempts: 0,
  };
  const client = {
    async query(sql, params = []) {
      clientQueries.push({ sql, params });
      if (sql.includes('SELECT id, aggregate_id')) {
        return { rows: [event], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = {
    async connect() {
      return client;
    },
    async query(sql, params) {
      poolQueries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  };

  const published = await publishBatch({
    pool,
    producer: {
      async send({ messages }) {
        sends += 1;
        assert.equal(messages[0].key, 'payment-1');
        if (sends === 1) throw new Error('temporary broker failure');
      },
    },
    topic: 'payments',
    breaker: new CircuitBreaker(),
    retries: 1,
    wait: async () => {},
  });

  assert.equal(published, 1);
  assert.equal(sends, 2);
  const claim = clientQueries.find(({ sql }) => sql.includes('SET claim_token'));
  const markedPublished = poolQueries.find(({ sql }) => sql.includes('published_at = now()'));
  assert.match(claim.params[1], /^[0-9a-f-]{36}$/i);
  assert.equal(markedPublished.params[1], claim.params[1]);
});
