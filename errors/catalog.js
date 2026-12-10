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
  WA_OUTSIDE_24H: { severity: SEVERITY.WARNING, httpStatus: 422, actionKey: 'use_template', message: 'The customer has not written in the last 24 hours, so only an approved template can be sent.' },
  WA_UNDELIVERABLE: { severity: SEVERITY.WARNING, httpStatus: 422, actionKey: 'check_number', message: 'WhatsApp could not deliver to this number. Check the number or remove it.' },
  WA_RATE_LIMIT: { severity: SEVERITY.WARNING, httpStatus: 429, actionKey: 'retried_automatically', message: 'WhatsApp is limiting messages right now. The message is retried automatically.' },
  WA_TOKEN_EXPIRED: { severity: SEVERITY.CRITICAL, httpStatus: 401, actionKey: 'renew_whatsapp_token', message: 'The WhatsApp access token has expired. An admin must renew it.' },
  WA_TEMPLATE_PARAMS: { severity: SEVERITY.ERROR, httpStatus: 422, actionKey: 'fix_template_fields', message: 'The WhatsApp template fields do not match the approved template.' },
  WA_TEMPLATE_MISSING: { severity: SEVERITY.WARNING, httpStatus: 422, actionKey: 'add_template', message: 'No approved WhatsApp template is available for this message.' },
  WA_MEDIA_INVALID: { severity: SEVERITY.WARNING, httpStatus: 422, actionKey: 'fix_media', message: 'The picture, video or voice file is not valid for WhatsApp.' },
  WA_SEND_FAILED: { severity: SEVERITY.ERROR, httpStatus: 502, actionKey: 'send_reference_to_developer', message: 'WhatsApp could not send this message.' },
  BROADCAST_NOT_RUNNABLE: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'refresh_and_retry', message: 'This campaign cannot be changed in its current state.' },
  DATABASE_UNAVAILABLE: { severity: SEVERITY.CRITICAL, httpStatus: 503, actionKey: 'retry_or_report', message: 'The database is not available right now.' },
  ADVANCE_POLICY_MISSING: { severity: SEVERITY.WARNING, httpStatus: 500, actionKey: 'set_advance_policy', message: 'No advance percentage is saved in Booking Payment Policy, so the default is used.' },
  PAYMENT_ACCOUNT_MISSING: { severity: SEVERITY.CRITICAL, httpStatus: 500, actionKey: 'add_payment_account', message: 'No payment account is set up, so customers cannot be given payment details.' },
  PRICE_MISMATCH: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'check_price', message: 'The booking total does not match the menu price. Staff should check it before confirming.' },
  SERVICE_UNKNOWN: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'check_service', message: 'This service is not set up in the CRM.' },
  SERVICE_INACTIVE: { severity: SEVERITY.WARNING, httpStatus: 409, actionKey: 'activate_service', message: 'This service is switched off, so it cannot be booked.' },
  SERVICE_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The service details are not valid.' },
  KEYWORD_LIST_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The word list is not valid.' },
  TEMPLATE_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The message template is not valid.' },
  TEMPLATE_MISSING: { severity: SEVERITY.ERROR, httpStatus: 404, actionKey: 'add_template', message: 'No message template exists with this key.' },
  TEMPLATE_TRANSLATION_MISSING: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'add_translation', message: 'A message template has no text in the customer language, so the default language was used.' },
  LANGUAGE_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'The language is not valid. Use en, roman or ur.' },
  ADULTS_REQUIRED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'At least one adult is needed for a booking.' },
  CHILD_BAND_UNCLEAR: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The children need to be counted per age group.' },
  CHILD_COUNT_INVALID: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The number of children is not valid.' },
  CHILD_COUNT_REQUIRED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The number of children has not been given yet.' },
  COUNT_AMBIGUOUS: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The reply holds more than one number, so the customer is asked to confirm the count.' },
  COUNT_REJECTED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The customer did not confirm the guest count.' },
  COUNT_UNCLEAR: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The guest count could not be read from the reply.' },
  DATE_INVALID: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The booking date is not valid. Use YYYY-MM-DD.' },
  DATE_PAST: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The booking date has already passed.' },
  GUARDIAN_REQUIRED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'It is not yet known whether a parent or guardian comes with the children.' },
  GUEST_LIMIT: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The guest count is above the allowed limit.' },
  PHONE_REQUIRED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'The customer phone number is required.' },
  PRICE_MISSING: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'No menu price is set for this service.' },
  SERVICE_NOT_SUPPORTED: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'This service is booked by room type or package, not by guest count.' },
  SLOT_INVALID: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'This time is not one of the service time slots.' },
  UNKNOWN_BAND: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'fix_input', message: 'This age group does not exist in the child policy.' },
  CANCELLATION_REASON_INVALID: { severity: SEVERITY.WARNING, httpStatus: 400, actionKey: 'fix_input', message: 'Enter a real cancellation reason: pick one from the list or write at least 5 characters.' },
  ACTIVITY_APPEND_ONLY: { severity: SEVERITY.ERROR, httpStatus: 403, actionKey: 'none', message: 'The activity history cannot be changed or deleted.' },
  REPLY_LANGUAGE_MISMATCH: { severity: SEVERITY.WARNING, httpStatus: 200, actionKey: 'none', message: 'The bot reply was written in a different language than the customer uses.' },
  CLIENT_ERROR_REPORTED: { severity: SEVERITY.ERROR, httpStatus: 202, actionKey: 'none', message: 'A problem in the CRM screen was reported.' },
  WORKFLOW_ERROR_REPORTED: { severity: SEVERITY.ERROR, httpStatus: 202, actionKey: 'none', message: 'A problem in the WhatsApp bot workflow was reported.' },
});

const isKnownCode = (code) => Object.prototype.hasOwnProperty.call(ERROR_CATALOG, code);

const describe = (code) => (isKnownCode(code) ? ERROR_CATALOG[code] : ERROR_CATALOG.INTERNAL_ERROR);

module.exports = { ERROR_CATALOG, SEVERITY, isKnownCode, describe };
