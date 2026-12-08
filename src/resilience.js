const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function retryWithBackoff(
  operation,
  { retries = 3, initialDelayMs = 100, maxDelayMs = 5000, wait = sleep } = {},
) {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= retries) {
        throw error;
      }
      const delay = Math.min(initialDelayMs * 2 ** attempt, maxDelayMs);
      attempt += 1;
      await wait(delay);
    }
  }
}

class CircuitBreaker {
  constructor({ failureThreshold = 5, resetTimeoutMs = 10000, now = Date.now } = {}) {
    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.now = now;
    this.failures = 0;
    this.openedAt = null;
    this.halfOpenRequest = false;
  }

  async execute(operation) {
    if (this.openedAt !== null) {
      if (this.now() - this.openedAt < this.resetTimeoutMs) {
        throw new Error('Circuit breaker is open');
      }
      if (this.halfOpenRequest) {
        throw new Error('Circuit breaker is half-open');
      }
      this.halfOpenRequest = true;
    }

    try {
      const result = await operation();
      this.failures = 0;
      this.openedAt = null;
      return result;
    } catch (error) {
      this.failures += 1;
      if (this.openedAt !== null || this.failures >= this.failureThreshold) {
        this.openedAt = this.now();
      }
      throw error;
    } finally {
      this.halfOpenRequest = false;
    }
  }
}

module.exports = { retryWithBackoff, CircuitBreaker };
