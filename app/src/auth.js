'use strict';
const crypto = require('crypto');
const { config } = require('./config');

// Write operations require the x-api-key header. The key lives in AWS Secrets Manager.
function requireApiKey(req, res, next) {
  const given = req.get('x-api-key') || '';
  const expected = config.apiKey || '';
  if (!expected) return res.status(503).json({ error: 'API key not configured on server' });
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Missing or invalid API key' });
  }
  return next();
}

module.exports = { requireApiKey };
