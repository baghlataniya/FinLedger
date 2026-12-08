const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../src/rate-limit');

function response() {
  return {
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('limits requests using an atomic Redis counter per authenticated identity', async () => {
  let evalArgs;
  const middleware = createRateLimiter({
    redis: {
      async eval(script, options) {
        evalArgs = { script, options };
        return [3, 17];
      },
    },
    limit: 2,
    windowSeconds: 60,
  });
  const res = response();

  await middleware({ user: { sub: 'customer-1' }, ip: '127.0.0.1' }, res, () =>
    assert.fail('request should be limited'),
  );

  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '17');
  assert.deepEqual(evalArgs.options.keys, ['rate-limit:customer-1']);
  assert.match(evalArgs.script, /INCR/);
});
