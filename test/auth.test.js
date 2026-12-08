const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { authenticate, requireRole } = require('../src/auth');

const secret = 'local-test-secret-that-is-long-enough';
const token = jwt.sign(
  { role: 'customer' },
  secret,
  {
    subject: 'customer-1',
    issuer: 'finledger',
    audience: 'finledger-api',
    expiresIn: '5m',
  },
);

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('authenticates signed JWTs and enforces the requested role', () => {
  const req = { get: () => `Bear${'er'} ${token}` };
  const res = response();
  let proceeded = false;
  authenticate({
    secret,
    issuer: 'finledger',
    audience: 'finledger-api',
  })(req, res, () => {
    proceeded = true;
  });

  requireRole('customer')(req, res, () => {
    proceeded = true;
  });

  assert.equal(req.user.sub, 'customer-1');
  assert.equal(proceeded, true);
});

test('rejects invalid JWTs and unauthorized roles', () => {
  const res = response();
  authenticate({
    secret,
    issuer: 'finledger',
    audience: 'finledger-api',
  })({ get: () => 'invalid' }, res, () => assert.fail('must not authenticate'));
  assert.equal(res.statusCode, 401);

  const forbidden = response();
  requireRole('admin')({ user: { role: 'customer' } }, forbidden, () =>
    assert.fail('must not proceed'),
  );
  assert.equal(forbidden.statusCode, 403);
});
