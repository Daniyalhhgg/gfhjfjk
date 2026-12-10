const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedOrigin } = require('../config/allowedOrigins');
const { setAuthCookie } = require('../utils/authCookie');

const withEnv = async (values, callback) => {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { return await callback(); } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const none = { ALLOWED_ORIGINS: undefined, ALLOWED_ORIGIN_PATTERNS: undefined };

test('a stranger Vercel project is rejected and the current CRM origin is accepted', async () => {
  await withEnv({ ...none, NODE_ENV: 'production' }, () => {
    assert.equal(isAllowedOrigin('https://hotelcrmfrontend-evil.vercel.app'), false);
    assert.equal(isAllowedOrigin('https://hotel-d-gates-ai-frontend-evil.vercel.app'), false);
    assert.equal(isAllowedOrigin('https://dgates.upsellerai.com'), true);
    assert.equal(isAllowedOrigin(undefined), true);
  });
});

test('localhost is allowed outside production only', async () => {
  await withEnv({ ...none, NODE_ENV: 'development' }, () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), true);
  });
  await withEnv({ ...none, NODE_ENV: 'production' }, () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), false);
    assert.equal(isAllowedOrigin('http://127.0.0.1:3000'), false);
  });
});

test('ALLOWED_ORIGINS replaces the built-in list', async () => {
  await withEnv({ ALLOWED_ORIGINS: 'https://crm.example.com, https://other.example.com', ALLOWED_ORIGIN_PATTERNS: undefined, NODE_ENV: 'production' }, () => {
    assert.equal(isAllowedOrigin('https://crm.example.com'), true);
    assert.equal(isAllowedOrigin('https://other.example.com'), true);
    assert.equal(isAllowedOrigin('https://dgates.upsellerai.com'), false);
  });
});

test('ALLOWED_ORIGIN_PATTERNS accepts only addresses that carry the team suffix, and ignores invalid patterns', async () => {
  await withEnv({
    ALLOWED_ORIGINS: undefined,
    ALLOWED_ORIGIN_PATTERNS: '^https://crm-frontend[a-z0-9-]*-myteam\\.vercel\\.app$,([unclosed',
    NODE_ENV: 'production',
  }, () => {
    assert.equal(isAllowedOrigin('https://crm-frontend-abc123-myteam.vercel.app'), true);
    assert.equal(isAllowedOrigin('https://crm-frontend-abc123-someoneelse.vercel.app'), false);
  });
});

const cookieOptions = (env) => withEnv(env, () => {
  let options;
  setAuthCookie({ cookie: (name, value, attributes) => { options = attributes; } }, 'token');
  return options;
});

test('the session cookie keeps SameSite=None in production by default and can be set to Lax', async () => {
  const defaults = await cookieOptions({ NODE_ENV: 'production', AUTH_COOKIE_SAMESITE: undefined });
  assert.equal(defaults.sameSite, 'none');
  assert.equal(defaults.secure, true);

  const lax = await cookieOptions({ NODE_ENV: 'production', AUTH_COOKIE_SAMESITE: 'lax' });
  assert.equal(lax.sameSite, 'lax');
  assert.equal(lax.httpOnly, true);

  const invalid = await cookieOptions({ NODE_ENV: 'production', AUTH_COOKIE_SAMESITE: 'whatever' });
  assert.equal(invalid.sameSite, 'none');

  const local = await cookieOptions({ NODE_ENV: 'development', AUTH_COOKIE_SAMESITE: undefined });
  assert.equal(local.sameSite, 'lax');
  assert.equal(local.secure, false);
});
