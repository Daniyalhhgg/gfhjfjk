const limits = require('../config/authLimits');

const MAX_TRACKED_KEYS = 10000;

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

// Counts failed logins per IP address and per email. After too many failures the key is locked.
// State lives in process memory, so it resets on restart and is per server instance.
const createLoginRateLimiter = ({
  maxFailures = limits.loginMaxFailures,
  windowMs = limits.loginWindowMs,
  lockMs = limits.loginLockMs,
  now = () => Date.now(),
} = {}) => {
  const entries = new Map();

  const prune = (currentTime) => {
    if (entries.size <= MAX_TRACKED_KEYS) return;
    for (const [key, entry] of entries) {
      const lockExpired = !entry.lockedUntil || entry.lockedUntil <= currentTime;
      if (lockExpired && currentTime - entry.windowStart > windowMs) entries.delete(key);
    }
  };

  const lockedSeconds = (key, currentTime) => {
    const entry = entries.get(key);
    if (!entry || !entry.lockedUntil) return 0;
    if (entry.lockedUntil <= currentTime) {
      entries.delete(key);
      return 0;
    }
    return Math.ceil((entry.lockedUntil - currentTime) / 1000);
  };

  const recordFailure = (key, currentTime) => {
    let entry = entries.get(key);
    if (!entry || currentTime - entry.windowStart > windowMs) {
      entry = { failures: 0, windowStart: currentTime, lockedUntil: 0 };
      entries.set(key, entry);
    }
    entry.failures += 1;
    if (entry.failures >= maxFailures) entry.lockedUntil = currentTime + lockMs;
  };

  const middleware = (req, res, next) => {
    const currentTime = now();
    const keys = [`ip:${req.ip || 'unknown'}`];
    const email = normalizeEmail(req.body && req.body.email);
    if (email) keys.push(`email:${email}`);

    const retryAfter = Math.max(...keys.map((key) => lockedSeconds(key, currentTime)));
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        success: false,
        code: 'AUTH_TOO_MANY_ATTEMPTS',
        message: 'Too many failed login attempts. Please try again later.',
        retryAfterSeconds: retryAfter,
      });
    }

    res.on('finish', () => {
      const finishedAt = now();
      if (res.statusCode === 401) {
        keys.forEach((key) => recordFailure(key, finishedAt));
        prune(finishedAt);
      } else if (res.statusCode < 400) {
        keys.filter((key) => key.startsWith('email:')).forEach((key) => entries.delete(key));
      }
    });
    return next();
  };

  middleware.reset = () => entries.clear();
  return middleware;
};

module.exports = createLoginRateLimiter();
module.exports.createLoginRateLimiter = createLoginRateLimiter;
