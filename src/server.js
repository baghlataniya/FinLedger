const { Kafka } = require('kafkajs');
const { Pool } = require('pg');
const { createClient } = require('redis');
const { createApp } = require('./app');
const { startOutboxWorker } = require('./outbox-worker');

async function start() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32) {
    throw new Error('JWT_SECRET must be set to at least 32 bytes');
  }

  const pool = new Pool();
  const redis = createClient({ url: process.env.REDIS_URL });
  redis.on('error', (error) => console.error('Redis connection error', error.message));
  await Promise.all([pool.query('SELECT 1'), redis.connect()]);

  const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092')
    .split(',')
    .map((broker) => broker.trim())
    .filter(Boolean);
  const kafka = new Kafka({ clientId: 'finledger', brokers });
  const producer = kafka.producer({ retry: { retries: 5 } });
  const worker = startOutboxWorker({
    pool,
    producer,
    topic: process.env.KAFKA_TOPIC || 'payments',
  });
  const app = createApp({
    pool,
    redis,
    jwtSecret,
    jwtIssuer: process.env.JWT_ISSUER || 'finledger',
    jwtAudience: process.env.JWT_AUDIENCE || 'finledger-api',
  });
  const server = app.listen(Number(process.env.PORT) || 3000);

  const shutdown = async () => {
    server.close();
    await worker.stop();
    await Promise.all([pool.end(), redis.quit()]);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error('FinLedger startup failed', error.message);
  process.exitCode = 1;
});
