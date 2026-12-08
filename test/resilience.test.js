const test = require('node:test');
const assert = require('node:assert/strict');
const { CircuitBreaker, retryWithBackoff } = require('../src/resilience');

test('retries with exponential delays and returns the successful result', async () => {
  const delays = [];
  let attempts = 0;
  const result = await retryWithBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('temporary');
      return 'sent';
    },
    { retries: 2, initialDelayMs: 10, wait: async (delay) => delays.push(delay) },
  );

  assert.equal(result, 'sent');
  assert.deepEqual(delays, [10, 20]);
});

test('opens after repeated failures and permits a half-open recovery attempt', async () => {
  let now = 0;
  const breaker = new CircuitBreaker({
    failureThreshold: 2,
    resetTimeoutMs: 100,
    now: () => now,
  });
  const fail = async () => {
    throw new Error('offline');
  };
  await assert.rejects(breaker.execute(fail), /offline/);
  await assert.rejects(breaker.execute(fail), /offline/);
  await assert.rejects(breaker.execute(async () => 'nope'), /open/);

  now = 101;
  assert.equal(await breaker.execute(async () => 'recovered'), 'recovered');
  assert.equal(await breaker.execute(async () => 'available'), 'available');
});
