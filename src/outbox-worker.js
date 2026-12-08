const { randomUUID } = require('node:crypto');
const { CircuitBreaker, retryWithBackoff } = require('./resilience');

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function claimEvents(pool, batchSize, leaseSeconds) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, aggregate_id, event_type, payload, attempts
       FROM outbox_events
       WHERE published_at IS NULL
         AND next_attempt_at <= now()
         AND (claimed_until IS NULL OR claimed_until < now())
       ORDER BY created_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize],
    );

    const claimed = [];
    for (const event of rows) {
      const claimToken = randomUUID();
      await client.query(
        `UPDATE outbox_events
         SET claim_token = $2, claimed_until = now() + ($3 * interval '1 second')
         WHERE id = $1`,
        [event.id, claimToken, leaseSeconds],
      );
      claimed.push({ ...event, claimToken });
    }
    await client.query('COMMIT');
    return claimed;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function publishBatch({
  pool,
  producer,
  topic,
  breaker,
  batchSize = 50,
  leaseSeconds = 60,
  retries = 3,
  wait,
}) {
  const events = await claimEvents(pool, batchSize, leaseSeconds);
  for (const event of events) {
    try {
      await breaker.execute(() =>
        retryWithBackoff(
          () =>
            producer.send({
              topic,
              messages: [
                {
                  key: event.aggregate_id,
                  value: JSON.stringify({
                    id: event.id,
                    type: event.event_type,
                    payload: event.payload,
                  }),
                },
              ],
            }),
          { retries, wait },
        ),
      );
      await pool.query(
        `UPDATE outbox_events
         SET published_at = now(), claimed_until = NULL, claim_token = NULL,
             last_error = NULL
         WHERE id = $1 AND claim_token = $2`,
        [event.id, event.claimToken],
      );
    } catch (error) {
      const attempts = Number(event.attempts) + 1;
      const delaySeconds = Math.min(2 ** attempts, 300);
      await pool.query(
        `UPDATE outbox_events
         SET attempts = attempts + 1,
             next_attempt_at = now() + ($3 * interval '1 second'),
             claimed_until = NULL, claim_token = NULL, last_error = $4
         WHERE id = $1 AND claim_token = $2`,
        [event.id, event.claimToken, delaySeconds, String(error.message).slice(0, 1000)],
      );
    }
  }
  return events.length;
}

function startOutboxWorker({
  pool,
  producer,
  topic,
  logger = console,
  pollIntervalMs = 1000,
  batchSize = 50,
}) {
  const breaker = new CircuitBreaker();
  let stopping = false;
  const done = (async () => {
    while (!stopping) {
      try {
        await producer.connect();
        const published = await publishBatch({
          pool,
          producer,
          topic,
          breaker,
          batchSize,
        });
        if (published === 0) {
          await sleep(pollIntervalMs);
        }
      } catch (error) {
        logger.error('Outbox worker cycle failed', error.message);
        await sleep(pollIntervalMs);
      }
    }
  })();

  return {
    async stop() {
      stopping = true;
      await done;
      await producer.disconnect();
    },
  };
}

module.exports = { claimEvents, publishBatch, startOutboxWorker };
