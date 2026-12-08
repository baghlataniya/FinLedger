const jwt = require('jsonwebtoken');

function authenticate({ secret, issuer, audience }) {
  return (req, res, next) => {
    const authorization = req.get('authorization') || '';
    const match = authorization.match(/^Bearer\s+([^\s]+)$/i);
    if (!match) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      req.user = jwt.verify(match[1], secret, {
        algorithms: ['HS256'],
        issuer,
        audience,
      });
      if (
        typeof req.user.sub !== 'string' ||
        !req.user.sub ||
        typeof req.user.role !== 'string' ||
        !Number.isFinite(req.user.exp) ||
        req.user.exp <= Math.floor(Date.now() / 1000)
      ) {
        return res.status(401).json({ error: 'Invalid authentication token' });
      }
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid authentication token' });
    }
  };
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    return next();
  };
}

module.exports = { authenticate, requireRole };
