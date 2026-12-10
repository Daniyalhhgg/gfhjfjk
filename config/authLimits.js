// Authentication limits. Every value can be overridden through environment variables.
const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const MINUTE_MS = 60 * 1000;

module.exports = {
  loginMaxFailures: toPositiveInt(process.env.LOGIN_MAX_FAILURES, 5),
  loginWindowMs: toPositiveInt(process.env.LOGIN_WINDOW_MINUTES, 15) * MINUTE_MS,
  loginLockMs: toPositiveInt(process.env.LOGIN_LOCK_MINUTES, 15) * MINUTE_MS,
  minPasswordLength: toPositiveInt(process.env.MIN_PASSWORD_LENGTH, 8),
};
