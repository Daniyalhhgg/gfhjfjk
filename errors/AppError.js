const { isKnownCode, describe } = require('./catalog');

// Throw this (or pass it to next) to return a catalogued error. Unknown codes are a programming mistake and fail loudly.
class AppError extends Error {
  constructor(code, { message, details, cause, status } = {}) {
    if (!isKnownCode(code)) throw new Error(`Unknown error code: ${code}`);
    const entry = describe(code);
    super(message || entry.message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = status || entry.httpStatus;
    this.severity = entry.severity;
    this.actionKey = entry.actionKey;
    this.details = details;
    if (cause) this.cause = cause;
  }
}

module.exports = AppError;
