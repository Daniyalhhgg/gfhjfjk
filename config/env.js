// Startup configuration check (step P1.2). Reads nothing from disk and has no side effects, so it can be tested.
// "required" keys stop the server with a readable message. "recommended" keys only print a warning, because the
// server has a safe built-in fallback for them.

const REQUIRED = [
  ['MONGODB_URI', 'MongoDB connection string'],
  ['JWT_SECRET', 'Secret used to sign login sessions'],
  ['WHATSAPP_ACCESS_TOKEN', 'WhatsApp Cloud API access token (WHATSAPP_TOKEN is accepted as an alias)'],
  ['WHATSAPP_PHONE_NUMBER_ID', 'WhatsApp phone number id'],
  ['N8N_API_KEY', 'Shared key the n8n bot sends in the x-api-key header'],
];

const RECOMMENDED = [
  ['WHATSAPP_API_VERSION', 'Graph API version, for example v18.0 (default v18.0)'],
  ['ALLOWED_ORIGINS', 'Comma separated list of CRM web addresses allowed to call the API'],
  ['DEFAULT_RESTAURANT_ID', 'Hotel id used for bot requests (has a built-in default)'],
  ['REDIS_URL', 'Redis connection for reminders and broadcast queues'],
  ['CLOUDINARY_CLOUD_NAME', 'Cloudinary account for menu and room media'],
  ['CLOUDINARY_API_KEY', 'Cloudinary API key'],
  ['CLOUDINARY_API_SECRET', 'Cloudinary API secret'],
];

const MIN_JWT_SECRET_LENGTH = 16;

const present = (env, key) => typeof env[key] === 'string' && env[key].trim() !== '';

// Host names of a MongoDB connection string (a replica-set URI can list several).
const mongoHosts = (uri) => {
  const match = String(uri || '').match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i);
  return match ? match[1].split(',').map((host) => host.replace(/:\d+$/, '').trim().toLowerCase()).filter(Boolean) : [];
};

// Step P10.1: a staging server must never reach the production database. With NODE_ENV=staging, PRODUCTION_DB_HOSTS
// (comma separated host names of the production MongoDB) must be set and MONGODB_URI must not use any of them.
const stagingProblems = (env) => {
  if (String(env.NODE_ENV || '').trim().toLowerCase() !== 'staging') return [];
  if (!present(env, 'PRODUCTION_DB_HOSTS')) return ['PRODUCTION_DB_HOSTS is missing: staging must list the production database hosts so it can refuse them'];
  const production = env.PRODUCTION_DB_HOSTS.split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
  const used = mongoHosts(env.MONGODB_URI);
  const clash = used.filter((host) => production.includes(host));
  return clash.length ? [`MONGODB_URI points at the production database (${clash.join(', ')}) while NODE_ENV=staging`] : [];
};

const checkEnv = (env = process.env) => {
  const errors = [];
  const warnings = [];

  for (const [key, purpose] of REQUIRED) {
    if (key === 'WHATSAPP_ACCESS_TOKEN') {
      if (!present(env, key) && !present(env, 'WHATSAPP_TOKEN')) errors.push(`${key} is missing: ${purpose}`);
      continue;
    }
    if (!present(env, key)) errors.push(`${key} is missing: ${purpose}`);
  }

  errors.push(...stagingProblems(env));

  if (present(env, 'JWT_SECRET') && env.JWT_SECRET.trim().length < MIN_JWT_SECRET_LENGTH) {
    errors.push(`JWT_SECRET is too short: use at least ${MIN_JWT_SECRET_LENGTH} random characters`);
  }

  for (const [key, purpose] of RECOMMENDED) {
    if (key === 'REDIS_URL') {
      if (!present(env, key) && !present(env, 'REDIS_HOST')) warnings.push(`${key} is not set: ${purpose}`);
      continue;
    }
    if (!present(env, key)) warnings.push(`${key} is not set: ${purpose}`);
  }

  return { errors, warnings };
};

// Called once from server.js before anything connects. Skipped in tests.
const assertEnv = (env = process.env, { log = console, exit = process.exit } = {}) => {
  const { errors, warnings } = checkEnv(env);
  warnings.forEach((line) => log.warn(`[config] ${line}`));
  if (errors.length === 0) return true;
  log.error('[config] The server cannot start. Fix these settings in the .env file or the host environment:');
  errors.forEach((line) => log.error(`[config]   - ${line}`));
  exit(1);
  return false;
};

module.exports = { checkEnv, assertEnv, mongoHosts, REQUIRED, RECOMMENDED };
