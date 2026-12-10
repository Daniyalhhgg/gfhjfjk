const crypto = require('crypto');

// Temporary safety net (step P0.6). Until every handler uses the shared error system, this keeps
// internal details (database messages, stack traces, query text) out of API responses.
// The full detail is written to the server log under a reference id that the caller can quote.

const GENERIC_MESSAGE = 'Something went wrong on our side. Please try again. If it keeps happening, quote the reference id.';
const MAX_LOGGED_TEXT = 1000;

const newReferenceId = () => `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

const clip = (value) => String(value === undefined ? '' : value).slice(0, MAX_LOGGED_TEXT);

const logServerError = (referenceId, req, detail) => {
  console.error(`[${referenceId}] ${req.method} ${req.originalUrl ? req.originalUrl.split('?')[0] : ''} ->`, detail);
};

const internalErrorBody = (referenceId) => ({
  success: false,
  code: 'INTERNAL_ERROR',
  message: GENERIC_MESSAGE,
  referenceId,
});

// Replaces the body of any 500 JSON response written by a handler's own catch block.
const maskServerErrors = (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode !== 500) return originalJson(body);
    const referenceId = newReferenceId();
    const original = body && typeof body === 'object'
      ? clip(body.message || body.error || JSON.stringify(body))
      : clip(body);
    logServerError(referenceId, req, original);
    return originalJson(internalErrorBody(referenceId));
  };
  next();
};

// Final error handler for anything thrown or passed to next(err).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, code: 'INVALID_JSON', message: 'The request body is not valid JSON.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ success: false, code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' });
  }
  if (err && err.message === 'CORS not allowed') {
    return res.status(403).json({ success: false, code: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not allowed.' });
  }

  const referenceId = newReferenceId();
  logServerError(referenceId, req, err && err.stack ? clip(err.stack) : clip(err));
  return res.status(500).json(internalErrorBody(referenceId));
};

module.exports = { maskServerErrors, errorHandler, GENERIC_MESSAGE };
