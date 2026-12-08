const express = require('express');
const client = require('prom-client');
const { authenticate, requireRole } = require('./auth');
const { PaymentError, createTransfer } = require('./payment-service');
const { createRateLimiter } = require('./rate-limit');

function createApp({ pool, redis, jwtSecret, jwtIssuer, jwtAudience }) {
  const app = express();
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  const requestDuration = new client.Histogram({
    name: 'finledger_http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use((req, res, next) => {
    const startedAt = process.hrtime.bigint();
    res.once('finish', () => {
      const route = req.route?.path || 'unmatched';
      requestDuration.observe(
        {
          method: req.method,
          route,
          status_code: String(res.statusCode),
        },
        Number(process.hrtime.bigint() - startedAt) / 1e9,
      );
    });
    next();
  });
  app.use(createRateLimiter({ redis, limit: 300, windowSeconds: 60 }));

  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', async (req, res, next) => {
    try {
      await Promise.all([pool.query('SELECT 1'), redis.ping()]);
      return res.json({ status: 'ready' });
    } catch (error) {
      return next(error);
    }
  });
  app.get('/metrics', async (req, res, next) => {
    try {
      res.set('Content-Type', registry.contentType);
      return res.send(await registry.metrics());
    } catch (error) {
      return next(error);
    }
  });
  app.post(
    '/api/transfers',
    authenticate({ secret: jwtSecret, issuer: jwtIssuer, audience: jwtAudience }),
    createRateLimiter({
      redis,
      limit: 60,
      windowSeconds: 60,
      identity: 'user',
    }),
    requireRole('customer', 'admin'),
    async (req, res) => {
      const payment = await createTransfer(pool, {
        actorId: req.user.sub,
        idempotencyKey: req.get('idempotency-key'),
        ...req.body,
      });
      return res.status(201).json(payment);
    },
  );

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }
    const status = error instanceof PaymentError ? error.status : error.status || 500;
    return res.status(status).json({
      error: status >= 500 ? 'Internal server error' : error.message,
    });
  });

  return app;
}

module.exports = { createApp };
