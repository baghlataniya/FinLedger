const incrementScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return {count, redis.call('TTL', KEYS[1])}
`;

function createRateLimiter({ redis, limit, windowSeconds }) {
  return async (req, res, next) => {
    try {
      const identity = req.user?.sub || req.ip;
      const [count, ttl] = await redis.eval(incrementScript, {
        keys: [`rate-limit:${identity}`],
        arguments: [String(windowSeconds)],
      });

      if (Number(count) > limit) {
        res.set('Retry-After', String(Math.max(1, Number(ttl))));
        return res.status(429).json({ error: 'Rate limit exceeded' });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { createRateLimiter };
