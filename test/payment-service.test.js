const test = require('node:test');
const assert = require('node:assert/strict');
const { createTransfer, PaymentError } = require('../src/payment-service');

const sourceId = '95e17074-d5af-4a08-97f8-050d40592152';
const destinationId = '27b21f67-0db9-4c72-8570-df92e6247f19';
const input = {
  actorId: 'customer-1',
  idempotencyKey: 'transfer-1',
  fromAccountId: sourceId,
  toAccountId: destinationId,
  amountMinor: 1250,
  currency: 'USD',
};

function fakePool({ duplicate, balance = '5000', owner = input.actorId } = {}) {
  const statements = [];
  const response = {
    id: 'existing-payment',
    status: 'settled',
    fromAccountId: sourceId,
    toAccountId: destinationId,
    amountMinor: 1250,
    currency: 'USD',
  };
  const client = {
    async query(sql, params = []) {
      statements.push({ sql, params });
      if (sql.includes('INSERT INTO idempotency_keys')) {
        return { rowCount: duplicate ? 0 : 1, rows: [] };
      }
      if (sql.includes('SELECT request_hash, response')) {
        return {
          rowCount: 1,
          rows: [{ request_hash: params[0] === 'different' ? 'different' : undefined }],
        };
      }
      if (sql.includes('SELECT id, owner_id')) {
        return {
          rowCount: 2,
          rows: [
            {
              id: sourceId,
              owner_id: owner,
              currency: 'USD',
              balance_minor: balance,
            },
            {
              id: destinationId,
              owner_id: 'customer-2',
              currency: 'USD',
              balance_minor: '0',
            },
          ],
        };
      }
      if (sql === 'COMMIT') return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release() {
      statements.push({ sql: 'RELEASE' });
    },
  };
  return {
    statements,
    response,
    pool: { async connect() { return client; } },
  };
}

test('creates a balanced ledger transfer under account locks and commits its outbox event', async () => {
  const { pool, statements } = fakePool();

  const payment = await createTransfer(pool, input);

  assert.equal(payment.status, 'settled');
  const lockIndex = statements.findIndex(({ sql }) => sql.includes('FOR UPDATE'));
  const debitIndex = statements.findIndex(({ sql }) => sql.includes("'debit'"));
  const outboxIndex = statements.findIndex(({ sql }) => sql.includes('INSERT INTO outbox_events'));
  assert.ok(lockIndex > 0);
  assert.ok(debitIndex > lockIndex);
  assert.ok(outboxIndex > debitIndex);
  assert.match(statements[lockIndex].sql, /ORDER BY id\s+FOR UPDATE/);
  assert.equal(statements.at(-2).sql, 'COMMIT');
});

test('replays a completed idempotent request without mutating accounts', async () => {
  const { pool, statements } = fakePool({ duplicate: true });
  const existingHash = require('node:crypto')
    .createHash('sha256')
    .update(
      JSON.stringify({
        fromAccountId: sourceId,
        toAccountId: destinationId,
        amountMinor: input.amountMinor,
        currency: input.currency,
      }),
    )
    .digest('hex');
  const client = await pool.connect();
  const query = client.query;
  client.query = async (sql, params = []) => {
    if (sql.includes('SELECT request_hash, response')) {
      statements.push({ sql, params });
      return { rowCount: 1, rows: [{ request_hash: existingHash, response: { id: 'saved' } }] };
    }
    return query(sql, params);
  };
  pool.connect = async () => client;

  const result = await createTransfer(pool, input);

  assert.deepEqual(result, { id: 'saved' });
  assert.equal(
    statements.some(({ sql }) => sql.includes('UPDATE accounts')),
    false,
  );
});

test('rolls back when funds are insufficient', async () => {
  const { pool, statements } = fakePool({ balance: '10' });

  await assert.rejects(createTransfer(pool, input), {
    name: 'PaymentError',
    status: 409,
    message: 'Insufficient funds',
  });
  assert.equal(statements.some(({ sql }) => sql.includes('UPDATE accounts')), false);
  assert.equal(statements.at(-2).sql, 'ROLLBACK');
});

test('rejects account access by a different owner', async () => {
  const { pool } = fakePool({ owner: 'another-customer' });
  await assert.rejects(createTransfer(pool, input), (error) => {
    assert.ok(error instanceof PaymentError);
    assert.equal(error.status, 403);
    return true;
  });
});

test('rejects invalid transfer amounts before opening a database connection', async () => {
  let connected = false;
  const pool = {
    async connect() {
      connected = true;
      throw new Error('unexpected connection');
    },
  };

  await assert.rejects(createTransfer(pool, { ...input, amountMinor: 0 }), {
    status: 400,
  });
  assert.equal(connected, false);
});
