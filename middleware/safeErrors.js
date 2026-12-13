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
    if (res.statusCode !== 500 || res.locals?.errorReported) return originalJson(body);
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

// The catalogue code for an error a handler raised on purpose with only an HTTP status.
const CODE_FOR_STATUS = { 400: 'VALIDATION_FAILED', 401: 'AUTH_REQUIRED', 403: 'AUTH_FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 422: 'VALIDATION_FAILED' };
const codeForStatus = (status) => CODE_FOR_STATUS[status] || 'VALIDATION_FAILED';
const isClientStatus = (status) => Number.isInteger(status) && status >= 400 && status < 500;

// Database driver errors and programming mistakes carry internal text (index names, queries, stack); they are never
// shown. Only a plain Error our own code threw (or one carrying its own 4xx status) is a message meant for the reader.
const isOwnError = (error) => Boolean(error) && (error.constructor === Error || isClientStatus(error.status));

// Answers an error a handler caught in its own catch block, with a catalogue code (HANDOVER 5.B.3, step P1.6):
// - AppError: its own code, status and message.
// - A duplicate record (MongoDB 11000): CONFLICT with the catalogue text, never the index details.
// - An error carrying a 4xx status: that status and its message, coded by status (NOT_FOUND, CONFLICT, ...).
// - options.status (4xx): the status this handler gives its own plain errors, e.g. 409 when a confirmation is refused.
// - options.extra: more fields for a 4xx answer that screens already read (e.g. available: false).
// - Anything else: 500 INTERNAL_ERROR with a reference id; the detail goes to the log and the Error Log only.
// The body keeps success and message, so screens and the bot that read message keep working.
const markReported = (res) => { res.locals = res.locals || {}; res.locals.errorReported = true; };
const sendCaughtError = (req, res, error, options = {}) => {
  if (error instanceof AppError) {
    const refId = error.httpStatus >= 500 ? reportServerError(req, error.code, error.message) : newRefId();
    if (error.httpStatus >= 500) markReported(res);
    return res.status(error.httpStatus).json(errorBody(error.code, refId, error.message));
  }
  if (error && error.code === 11000) {
    const refId = reportServerError(req, 'CONFLICT', clip(error.message));
    return res.status(409).json(errorBody(options.conflictCode || 'CONFLICT', refId, options.conflictMessage));
  }
  const ownStatus = isClientStatus(error && error.status) ? error.status : (isOwnError(error) && isClientStatus(options.status) ? options.status : null);
  if (ownStatus) {
    const code = options.code || codeForStatus(ownStatus);
    return res.status(ownStatus).json({ ...errorBody(code, newRefId(), String(error.message || describe(code).message)), ...(options.extra || {}) });
  }
  const detail = error && error.stack ? clip(error.stack) : clip(error);
  markReported(res);
  return res.status(500).json(errorBody('INTERNAL_ERROR', reportServerError(req, 'INTERNAL_ERROR', detail)));
};

module.exports = { maskServerErrors, errorHandler, errorBody, sendCaughtError, GENERIC_MESSAGE };
