// Every error the API can return has a code here (step P1.6): its severity, HTTP status, a default English message
// and an action key the CRM uses to tell staff what to do. Messages for other languages arrive with the message
// templates in step P4.2; until then this English text is the fallback.

const SEVERITY = Object.freeze({ INFO: 'info', WARNING: 'warning', ERROR: 'error', CRITICAL: 'critical' });

const ERROR_CATALOG = Object.freeze({
  INTERNAL_ERROR: { severity: SEVERITY.ERROR, httpStatus: 500, actionKey: 'retry_or_report', message: 'Something went wrong on our side. Please try again. If it keeps happening, quote the reference id.' },
  VALIDATION_FAILED: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'Some of the information sent is missing or not valid.' },
  INVALID_JSON: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The request body is not valid JSON.' },
  PAYLOAD_TOO_LARGE: { severity: SEVERITY.WARNING, httpStatus: 413, actionKey: 'fix_input', message: 'The request is too large.' },
  NOT_FOUND: { severity: SEVERITY.WARNING, httpStatus: 404, actionKey: 'check_link', message: 'The requested item could not be found.' },
  CONFLICT: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'refresh_and_retry', message: 'This item was changed or already exists.' },
  ORIGIN_NOT_ALLOWED: { severity: SEVERITY.WARNING, httpStatus: 403, actionKey: 'contact_admin', message: 'Request origin is not allowed.' },
  AUTH_REQUIRED: { severity: SEVERITY.WARNING, httpStatus: 401, actionKey: 'sign_in', message: 'Please sign in to continue.' },
  AUTH_FORBIDDEN: { severity: SEVERITY.WARNING, httpStatus: 403, actionKey: 'contact_admin', message: 'You do not have permission to do this' },
  AUTH_TOO_MANY_ATTEMPTS: { severity: SEVERITY.WARNING, httpStatus: 429, actionKey: 'wait_and_retry', message: 'Too many failed sign-in attempts. Please try again later.' },
  BOT_AUTH_INVALID_KEY: { severity: SEVERITY.ERROR, httpStatus: 401, actionKey: 'check_bot_key', message: 'Invalid API key' },
  WHATSAPP_NOT_CONFIGURED: { severity: SEVERITY.CRITICAL, httpStatus: 503, actionKey: 'configure_whatsapp', message: 'WhatsApp Cloud API credentials are not configured.' },
  WHATSAPP_SEND_FAILED: { severity: SEVERITY.ERROR, httpStatus: 502, actionKey: 'resend_message', message: 'The WhatsApp message could not be sent.' },
  WHATSAPP_RATE_LIMITED: { severity: SEVERITY.WARNING, httpStatus: 429, actionKey: 'wait_and_retry', message: 'WhatsApp is limiting messages right now. Please try again shortly.' },
  DATABASE_UNAVAILABLE: { severity: SEVERITY.CRITICAL, httpStatus: 503, actionKey: 'retry_or_report', message: 'The database is not available right now.' },
  ADVANCE_POLICY_MISSING: { severity: SEVERITY.WARNING, httpStatus: 500, actionKey: 'set_advance_policy', message: 'No advance percentage is saved in Booking Payment Policy, so the default is used.' },
  PAYMENT_ACCOUNT_MISSING: { severity: SEVERITY.CRITICAL, httpStatus: 500, actionKey: 'add_payment_account', message: 'No payment account is set up, so customers cannot be given payment details.' },
  PRICE_MISMATCH: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'check_price', message: 'The booking total does not match the menu price. Staff should check it before confirming.' },
  SERVICE_UNKNOWN: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'check_service', message: 'This service is not set up in the CRM.' },
  SERVICE_INACTIVE: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'activate_service', message: 'This service is switched off, so it cannot be booked.' },
  SERVICE_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The service details are not valid.' },
  CLIENT_ERROR_REPORTED: { severity: SEVERITY.ERROR, httpStatus: 202, actionKey: 'none', message: 'A problem in the CRM screen was reported.' },
  WORKFLOW_ERROR_REPORTED: { severity: SEVERITY.ERROR, httpStatus: 202, actionKey: 'none', message: 'A problem in the WhatsApp bot workflow was reported.' },
});

const isKnownCode = (code) => Object.prototype.hasOwnProperty.call(ERROR_CATALOG, code);

const describe = (code) => (isKnownCode(code) ? ERROR_CATALOG[code] : ERROR_CATALOG.INTERNAL_ERROR);

module.exports = { ERROR_CATALOG, SEVERITY, isKnownCode, describe };
