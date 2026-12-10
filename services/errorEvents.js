const crypto = require('crypto');
const mongoose = require('mongoose');
const ErrorEvent = require('../models/ErrorEvent');
const { DEFAULT_RESTAURANT_ID } = require('../config/tenant');
const { isKnownCode, describe } = require('../errors/catalog');
const logger = require('../utils/logger');

const MAX_CONTEXT_CHARS = 2000;

const newRefId = () => `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

const clip = (value, max) => String(value === undefined || value === null ? '' : value).slice(0, max);

const safeContext = (context) => {
  if (context === undefined || context === null) return null;
  try {
    const text = JSON.stringify(context);
    if (text.length <= MAX_CONTEXT_CHARS) return JSON.parse(text);
    return { truncated: text.slice(0, MAX_CONTEXT_CHARS) };
  } catch {
    return null;
  }
};

// Stores one error event. Never throws and never blocks the response: a failure to log must not break a request.
const recordError = (input = {}) => {
  const code = isKnownCode(input.code) ? input.code : 'INTERNAL_ERROR';
  const refId = input.refId || newRefId();
  if (mongoose.connection.readyState !== 1) return refId;
  ErrorEvent.create({
    restaurantId: input.restaurantId || DEFAULT_RESTAURANT_ID,
    code,
    refId,
    severity: input.severity || describe(code).severity,
    source: input.source || 'api',
    route: clip(input.route, 300),
    method: clip(input.method, 10),
    actor: clip(input.actor, 160),
    customerPhone: clip(input.customerPhone, 30),
    bookingId: clip(input.bookingId, 60),
    detail: clip(input.detail, 1000),
    context: safeContext(input.context),
  }).catch((error) => logger.warn(`Could not store error event ${refId}: ${error.message}`));
  return refId;
};

module.exports = { recordError, newRefId };
