const axios = require('axios');

// The only place that talks to the WhatsApp Cloud (Graph) API (step P1.5).
// Every call uses the API version from WHATSAPP_API_VERSION, a request timeout, and a short retry with backoff
// for rate limits (429) and temporary gateway failures (502, 503, 504).

const GRAPH_BASE = 'https://graph.facebook.com';
const DEFAULT_API_VERSION = 'v18.0';
const DEFAULT_TIMEOUT_MS = 10 * 1000;
const MAX_RETRIES = 2;
const RETRY_BASE_MS = 500;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

const clean = (value) => String(value === undefined || value === null ? '' : value).trim();
const { digitsOnly } = require('../utils/phone');

const getApiVersion = () => clean(process.env.WHATSAPP_API_VERSION) || DEFAULT_API_VERSION;
const getAccessToken = () => clean(process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN);
const getPhoneNumberId = () => clean(process.env.WHATSAPP_PHONE_NUMBER_ID);

const graphUrl = (path) => `${GRAPH_BASE}/${getApiVersion()}/${String(path).replace(/^\/+/, '')}`;

const authHeaders = (accessToken = getAccessToken(), extra = {}) => ({
  Authorization: `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
  ...extra,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const requireCredentials = ({ phoneNumberId, accessToken } = {}) => {
  const id = clean(phoneNumberId) || getPhoneNumberId();
  const token = clean(accessToken) || getAccessToken();
  if (!id || !token) throw new Error('WhatsApp Cloud API credentials are not configured.');
  return { phoneNumberId: id, accessToken: token };
};

// Runs one API call, retrying temporary failures. The original axios error is re-thrown so callers can still read
// error.response.status and error.response.data.error.message.
const withRetry = async (call, { retries = MAX_RETRIES, wait = sleep } = {}) => {
  let attempt = 0;
  for (;;) {
    try {
      return await call();
    } catch (error) {
      const status = error && error.response && error.response.status;
      const temporary = RETRYABLE_STATUS.has(status) || (!error.response && error.code === 'ECONNABORTED');
      if (!temporary || attempt >= retries) throw error;
      await wait(RETRY_BASE_MS * (2 ** attempt));
      attempt += 1;
    }
  }
};

// Sends a prepared message payload and returns the axios response (use response.data).
const sendMessage = async (payload, options = {}) => {
  const { phoneNumberId, accessToken } = requireCredentials(options);
  return withRetry(() => axios.post(graphUrl(`${phoneNumberId}/messages`), payload, {
    headers: authHeaders(accessToken),
    timeout: options.timeout || DEFAULT_TIMEOUT_MS,
  }), options);
};

const sendText = (to, body, options = {}) => sendMessage({
  messaging_product: 'whatsapp',
  to: digitsOnly(to),
  type: 'text',
  text: { body: String(body === undefined || body === null ? '' : body) },
}, options);

// media: { link } or { id }, plus optional caption and filename (documents only).
const sendMedia = (to, type, media, options = {}) => sendMessage({
  messaging_product: 'whatsapp',
  to: digitsOnly(to),
  type,
  [type]: media,
}, options);

const sendImage = (to, media, options) => sendMedia(to, 'image', media, options);
const sendDocument = (to, media, options) => sendMedia(to, 'document', media, options);

const sendTemplate = (to, { name, language, components = [] }, options = {}) => sendMessage({
  messaging_product: 'whatsapp',
  to: digitsOnly(to),
  type: 'template',
  template: { name, language: { code: language }, ...(components.length ? { components } : {}) },
}, options);

const markRead = (messageId, options = {}) => sendMessage({
  messaging_product: 'whatsapp',
  status: 'read',
  message_id: messageId,
}, options);

// Returns the media description (url, mime_type, filename, ...) for an incoming media id.
const getMedia = async (mediaId, options = {}) => {
  const accessToken = clean(options.accessToken) || getAccessToken();
  if (!accessToken) throw new Error('WhatsApp Cloud API credentials are not configured.');
  return withRetry(() => axios.get(graphUrl(encodeURIComponent(mediaId)), {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: options.timeout || DEFAULT_TIMEOUT_MS,
  }), options);
};

// Uploads a media file (form-data) and returns the axios response with the new media id in data.id.
const uploadMedia = async (form, options = {}) => {
  const { phoneNumberId, accessToken } = requireCredentials(options);
  return withRetry(() => axios.post(graphUrl(`${phoneNumberId}/media`), form, {
    headers: { Authorization: `Bearer ${accessToken}`, ...form.getHeaders() },
    timeout: options.timeout || 30 * 1000,
  }), options);
};

// Lists the message templates of the WhatsApp Business Account (one page; follow `paging.next` for more).
const getTemplates = async (wabaId, options = {}) => {
  const accessToken = clean(options.accessToken) || getAccessToken();
  if (!accessToken || !clean(wabaId)) throw new Error('WhatsApp Cloud API credentials are not configured.');
  return withRetry(() => axios.get(graphUrl(`${clean(wabaId)}/message_templates`), {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { limit: 100, fields: 'name,id,status,category,language,components', ...(options.after ? { after: options.after } : {}) },
    timeout: options.timeout || DEFAULT_TIMEOUT_MS,
  }), options);
};

// Reads the hotel's WhatsApp number from Meta. Used by System status to check that the access token still works.
const getPhoneNumberInfo = async (options = {}) => {
  const { phoneNumberId, accessToken } = requireCredentials(options);
  return axios.get(graphUrl(phoneNumberId), {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { fields: 'display_phone_number,verified_name,quality_rating' },
    timeout: options.timeout || DEFAULT_TIMEOUT_MS,
  });
};

// Reads the reason Meta gave for a failed call.
const describeError = (error) => {
  const meta = error && error.response && error.response.data && error.response.data.error;
  return {
    status: error && error.response ? error.response.status : null,
    metaCode: meta && meta.code !== undefined ? meta.code : null,
    message: (meta && meta.message) || (error && error.message) || 'WhatsApp request failed.',
  };
};

module.exports = {
  getPhoneNumberInfo,
  graphUrl,
  authHeaders,
  getApiVersion,
  getAccessToken,
  getPhoneNumberId,
  sendMessage,
  sendText,
  sendMedia,
  sendImage,
  sendDocument,
  sendTemplate,
  markRead,
  getMedia,
  uploadMedia,
  getTemplates,
  describeError,
  withRetry,
};
