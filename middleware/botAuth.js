const crypto = require('crypto');
const auth = require('./auth');

const KEY_HEADER = 'x-api-key';

// Hash both values first so the comparison is constant-time even when the lengths differ.
const safeEqual = (provided, expected) => {
  const a = crypto.createHash('sha256').update(String(provided)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
};

const keyIsValid = (req) => {
  const expected = process.env.N8N_API_KEY;
  const provided = req.get(KEY_HEADER);
  if (!expected || typeof provided !== 'string' || provided === '') return false;
  return safeEqual(provided, expected);
};

const reject = (res) => res.status(401).json({
  success: false,
  code: 'BOT_AUTH_INVALID_KEY',
  message: 'Invalid API key',
});

// Bot-only routes. Fails closed: when N8N_API_KEY is not configured every request is rejected.
const botAuth = (req, res, next) => (keyIsValid(req) ? next() : reject(res));

// Routes used by the bot and also by the signed-in CRM. A key header is checked when present,
// otherwise the normal admin session is required.
const botOrAdminAuth = (req, res, next) => {
  if (typeof req.get(KEY_HEADER) === 'string' && req.get(KEY_HEADER) !== '') {
    return keyIsValid(req) ? next() : reject(res);
  }
  return auth(req, res, next);
};

module.exports = botAuth;
module.exports.botAuth = botAuth;
module.exports.botOrAdminAuth = botOrAdminAuth;
