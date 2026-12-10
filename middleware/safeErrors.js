const AppError = require('../errors/AppError');
const { describe } = require('../errors/catalog');
const { recordError, newRefId } = require('../services/errorEvents');
const logger = require('../utils/logger');

// Keeps internal details (database messages, stack traces, query text) out of API responses (steps P0.6, P1.6).
// Every error response carries a catalogue code and a reference id. The full detail is written to the server log
// and the Error Log under that reference id.

const GENERIC_MESSAGE = describe('INTERNAL_ERROR').message;
const MAX_LOGGED_TEXT = 1000;

const clip = (value) => String(value === undefined ? '' : value).slice(0, MAX_LOGGED_TEXT);
const routeOf = (req) => (req.originalUrl ? req.originalUrl.split('?')[0] : '');
const actorOf = (req) => (req.admin && (req.admin.email || req.admin.name)) || (req.restaurantId && !req.admin ? 'bot' : '');

const errorBody = (code, refId, message) => {
  const entry = describe(code);
  const text = message || entry.message;
  return {
    success: false,
    code,
    message: text,
    referenceId: refId,
    error: { code, message: text, severity: entry.severity, refId, action: entry.actionKey },
  };
};

const reportServerError = (req, code, detail) => {
  const refId = newRefId();
  logger.error(`[${refId}] ${req.method} ${routeOf(req)} -> ${detail}`);
  recordError({
    refId,
    code,
    restaurantId: req.restaurantId || (req.admin && req.admin.restaurantId),
    route: routeOf(req),
    method: req.method,
    actor: actorOf(req),
    detail,
  });
  return refId;
};

// Replaces the body of any 500 JSON response written by a handler's own catch block.
const maskServerErrors = (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode !== 500) return originalJson(body);
    const original = body && typeof body === 'object'
      ? clip(body.message || body.error || JSON.stringify(body))
      : clip(body);
    return originalJson(errorBody('INTERNAL_ERROR', reportServerError(req, 'INTERNAL_ERROR', original)));
  };
  next();
};

// Final error handler for anything thrown or passed to next(err).
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    const refId = err.httpStatus >= 500 ? reportServerError(req, err.code, err.message) : newRefId();
    return res.status(err.httpStatus).json(errorBody(err.code, refId, err.message));
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json(errorBody('INVALID_JSON', newRefId()));
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json(errorBody('PAYLOAD_TOO_LARGE', newRefId()));
  }
  if (err && err.message === 'CORS not allowed') {
    return res.status(403).json(errorBody('ORIGIN_NOT_ALLOWED', newRefId()));
  }

  const detail = err && err.stack ? clip(err.stack) : clip(err);
  return res.status(500).json(errorBody('INTERNAL_ERROR', reportServerError(req, 'INTERNAL_ERROR', detail)));
};

module.exports = { maskServerErrors, errorHandler, errorBody, GENERIC_MESSAGE };
