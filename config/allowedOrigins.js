// Browser origins allowed to call the API and open the live (socket) connection.
//
// Configure them with environment variables:
//   ALLOWED_ORIGINS          comma separated exact origins, e.g. "https://dgates.upsellerai.com"
//   ALLOWED_ORIGIN_PATTERNS  comma separated regular expressions, for Vercel preview addresses.
//                            Every pattern must include your team suffix, for example
//                            "^https://crm-frontend[a-z0-9-]*-daniyal1\.vercel\.app$".
//                            A pattern without the suffix would match any stranger's project.
//
// Local development origins (localhost) are allowed only when NODE_ENV is not "production".

const splitList = (value) => String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
const logger = require('../utils/logger');

// Used only while ALLOWED_ORIGINS is not set, so an existing deployment keeps working.
// Set ALLOWED_ORIGINS in production and this list is no longer used.
const LEGACY_ORIGINS = [
  'https://dgates.upsellerai.com',
  'https://crm-frontend-fzlmf8woj-daniyal1.vercel.app',
  'https://hotelcrmfrontend.vercel.app',
  'https://hotel-d-gates-ai-frontend.vercel.app',
  'https://crm-frontend-omega-six.vercel.app',
];
const LEGACY_PATTERNS = [/^https:\/\/crm-frontend[a-z0-9-]*-daniyal1\.vercel\.app$/];

const LOCAL_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
];

const compilePatterns = (sources) => sources.flatMap((source) => {
  try {
    return [new RegExp(source)];
  } catch (error) {
    logger.error(`Ignoring invalid ALLOWED_ORIGIN_PATTERNS entry: ${source}`);
    return [];
  }
});

const getOriginRules = () => {
  const configuredOrigins = splitList(process.env.ALLOWED_ORIGINS);
  const configuredPatterns = compilePatterns(splitList(process.env.ALLOWED_ORIGIN_PATTERNS));
  const usingLegacyDefaults = configuredOrigins.length === 0 && configuredPatterns.length === 0;
  const isProduction = process.env.NODE_ENV === 'production';

  return {
    usingLegacyDefaults,
    origins: [
      ...(usingLegacyDefaults ? LEGACY_ORIGINS : configuredOrigins),
      ...(isProduction ? [] : LOCAL_ORIGINS),
    ],
    patterns: usingLegacyDefaults ? LEGACY_PATTERNS : configuredPatterns,
  };
};

// Requests without an Origin header (server-to-server calls such as n8n) are not browser requests.
// Cookie-authenticated browser requests must still carry an allowed Origin (see middleware/csrfOrigin.js).
const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  const { origins, patterns } = getOriginRules();
  return origins.includes(origin) || patterns.some((pattern) => pattern.test(origin));
};

const describeOriginConfig = () => {
  const { usingLegacyDefaults } = getOriginRules();
  return usingLegacyDefaults
    ? 'ALLOWED_ORIGINS is not set: using the built-in origin list. Set ALLOWED_ORIGINS in production.'
    : 'Allowed origins come from ALLOWED_ORIGINS and ALLOWED_ORIGIN_PATTERNS.';
};

module.exports = { isAllowedOrigin, getOriginRules, describeOriginConfig };
