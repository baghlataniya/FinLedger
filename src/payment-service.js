const { createHash, randomUUID } = require('node:crypto');

class PaymentError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'PaymentError';
    this.status = status;
  }
}

const isUuid = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );

async function createTransfer(pool, input) {
  const {
    actorId,
    idempotencyKey,
    fromAccountId,
    toAccountId,
    amountMinor,
    currency,
  } = input;

  if (
    typeof actorId !== 'string' ||
    !actorId ||
    typeof idempotencyKey !== 'string' ||
    !idempotencyKey.trim() ||
    idempotencyKey.length > 255 ||
    !isUuid(fromAccountId) ||
    !isUuid(toAccountId) ||
    fromAccountId.toLowerCase() === toAccountId.toLowerCase() ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    throw new PaymentError(400, 'Invalid transfer details');
  }

  const sourceId = fromAccountId.toLowerCase();
  const destinationId = toAccountId.toLowerCase();
  const normalizedKey = idempotencyKey.trim();
  const requestHash = createHash('sha256')
    .update(
      JSON.stringify({
        fromAccountId: sourceId,
        toAccountId: destinationId,
        amountMinor,
        currency,
      }),
    )
    .digest('hex');
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const reservation = await client.query(
      `INSERT INTO idempotency_keys (actor_id, idempotency_key, request_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (actor_id, idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [actorId, normalizedKey, requestHash],
    );

    if (reservation.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response
         FROM idempotency_keys
         WHERE actor_id = $1 AND idempotency_key = $2`,
        [actorId, normalizedKey],
      );
      const record = existing.rows[0];
      if (!record || record.request_hash !== requestHash) {
        throw new PaymentError(409, 'Idempotency key already used');
      }
      if (!record.response) {
        throw new PaymentError(409, 'Transfer with this key is still processing');
      }
      await client.query('COMMIT');
      transactionStarted = false;
      return record.response;
    }

    const accounts = await client.query(
      `SELECT id, owner_id, currency, balance_minor
       FROM accounts
       WHERE id = ANY($1::uuid[])
       ORDER BY id
       FOR UPDATE`,
      [[sourceId, destinationId]],
    );
    if (accounts.rowCount !== 2) {
      throw new PaymentError(404, 'Account not found');
    }

    const accountById = new Map(
      accounts.rows.map((account) => [account.id, account]),
    );
    const source = accountById.get(sourceId);
    const destination = accountById.get(destinationId);
    if (source.owner_id !== actorId) {
      throw new PaymentError(403, 'Account access denied');
    }
    if (source.currency !== currency || destination.currency !== currency) {
      throw new PaymentError(400, 'Account currency mismatch');
    }
    if (BigInt(source.balance_minor) < BigInt(amountMinor)) {
      throw new PaymentError(409, 'Insufficient funds');
    }

    const paymentId = randomUUID();
    const payment = {
      id: paymentId,
      status: 'settled',
      fromAccountId: sourceId,
      toAccountId: destinationId,
      amountMinor,
      currency,
    };

    await client.query(
      `UPDATE accounts SET balance_minor = balance_minor - $1 WHERE id = $2`,
      [amountMinor, sourceId],
    );
    await client.query(
      `UPDATE accounts SET balance_minor = balance_minor + $1 WHERE id = $2`,
      [amountMinor, destinationId],
    );
    await client.query(
      `INSERT INTO payments
         (id, from_account_id, to_account_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, $4, $5, 'settled')`,
      [paymentId, sourceId, destinationId, amountMinor, currency],
    );
    await client.query(
      `INSERT INTO ledger_entries
         (payment_id, account_id, entry_type, amount_minor, currency)
       VALUES
         ($1, $2, 'debit', $3, $5),
         ($1, $4, 'credit', $3, $5)`,
      [paymentId, sourceId, amountMinor, destinationId, currency],
    );
    await client.query(
      `INSERT INTO outbox_events (aggregate_id, event_type, payload)
       VALUES ($1, 'payment.settled', $2::jsonb)`,
      [paymentId, JSON.stringify(payment)],
    );
    await client.query(
      `UPDATE idempotency_keys
       SET response = $3::jsonb
       WHERE actor_id = $1 AND idempotency_key = $2`,
      [actorId, normalizedKey, JSON.stringify(payment)],
    );
    await client.query('COMMIT');
    transactionStarted = false;
    return payment;
  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { createTransfer, PaymentError };
