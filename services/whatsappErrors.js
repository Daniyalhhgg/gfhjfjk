const { describe, isKnownCode } = require("../errors/catalog");

// Turns what Meta returned into one catalogue code, so staff see the same words and the same action every time (step P7.1).
const META_CODES = Object.freeze({
  131047: "WA_OUTSIDE_24H",
  131026: "WA_UNDELIVERABLE",
  131021: "WA_UNDELIVERABLE", // sender and receiver are the same number
  131030: "WA_RECIPIENT_NOT_ALLOWED", // the number is not on the allowed list of a test-mode WhatsApp app
  130429: "WA_RATE_LIMIT",
  131056: "WA_RATE_LIMIT",
  4: "WA_RATE_LIMIT",
  80007: "WA_RATE_LIMIT",
  190: "WA_TOKEN_EXPIRED",
  132000: "WA_TEMPLATE_PARAMS",
  132012: "WA_TEMPLATE_PARAMS",
  132001: "WA_TEMPLATE_MISSING",
  131053: "WA_MEDIA_INVALID",
});

const RETRYABLE = new Set(["WA_RATE_LIMIT"]);

const metaPart = (error) => {
  const meta = error && error.response && error.response.data && error.response.data.error;
  return {
    status: error && error.response ? error.response.status : null,
    metaCode: meta && meta.code !== undefined && meta.code !== null ? Number(meta.code) : null,
    detail: (meta && (meta.error_data && meta.error_data.details ? `${meta.message} ${meta.error_data.details}` : meta.message)) || (error && error.message) || "",
  };
};

// error -> { code, metaCode, retryable, detail, message, action }. `detail` is Meta's own text, kept for the developer only.
const classify = (error) => {
  if (error && error.code && !error.response && isKnownCode(error.code)) {
    const known = describe(error.code);
    return { code: error.code, metaCode: null, retryable: RETRYABLE.has(error.code), detail: error.message || "", message: known.message, action: known.actionKey };
  }
  const { status, metaCode, detail } = metaPart(error);
  let code = metaCode !== null && META_CODES[metaCode];
  if (!code && status === 429) code = "WA_RATE_LIMIT";
  if (!code && status === 401) code = "WA_TOKEN_EXPIRED";
  if (!code && /credentials are not configured/i.test(detail)) code = "WHATSAPP_NOT_CONFIGURED";
  if (!code) code = "WA_SEND_FAILED";
  const known = describe(code);
  return { code, metaCode, retryable: RETRYABLE.has(code), detail: String(detail).slice(0, 500), message: known.message, action: known.actionKey };
};

module.exports = { classify, META_CODES };
