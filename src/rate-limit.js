const { ipKeyGenerator, rateLimit } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');

function createRateLimiter({
  redis,
  limit,
  windowSeconds,
  identity = 'ip',
  store,
}) {
  const redisStore =
    store ||
    new RedisStore({
      prefix: `finledger:${identity}:`,
      sendCommand: (...args) => redis.sendCommand(args),
    });

  return rateLimit({
    windowMs: windowSeconds * 1000,
    limit,
    store: redisStore,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator:
      identity === 'user'
        ? (req) => {
            if (req.user?.sub) return `user:${req.user.sub}`;
            return `ip:${ipKeyGenerator(req.ip)}`;
          }
        : undefined,
    handler: (req, res) => res.status(429).json({ error: 'Rate limit exceeded' }),
  });
}

module.exports = { createRateLimiter };
