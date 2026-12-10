const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { botAuth, botOrAdminAuth } = require('../middleware/botAuth');

const withKey = async (value, callback) => {
  const previous = process.env.N8N_API_KEY;
  if (value === undefined) delete process.env.N8N_API_KEY;
  else process.env.N8N_API_KEY = value;
  try { return await callback(); } finally {
    if (previous === undefined) delete process.env.N8N_API_KEY;
    else process.env.N8N_API_KEY = previous;
  }
};

const run = (middleware, headers = {}, cookies = {}) => {
  const req = {
    cookies,
    originalUrl: '/api/test',
    get: (name) => headers[name.toLowerCase()],
  };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalled = false;
  const result = middleware(req, res, () => { nextCalled = true; });
  return Promise.resolve(result).then(() => ({ res, req, nextCalled }));
};

test('bot routes are rejected when N8N_API_KEY is not configured, even if a key is sent', async () => {
  await withKey(undefined, async () => {
    assert.equal((await run(botAuth, {})).res.statusCode, 401);
    assert.equal((await run(botAuth, { 'x-api-key': 'anything' })).res.statusCode, 401);
    assert.equal((await run(botAuth, { 'x-api-key': '' })).res.statusCode, 401);
  });
});

test('bot routes reject a missing or wrong key and accept the right one', async () => {
  await withKey('secret-key', async () => {
    assert.equal((await run(botAuth, {})).res.statusCode, 401);
    assert.equal((await run(botAuth, { 'x-api-key': 'secret-kex' })).res.statusCode, 401);
    assert.equal((await run(botAuth, { 'x-api-key': 'secret-key-longer' })).res.statusCode, 401);
    const ok = await run(botAuth, { 'x-api-key': 'secret-key' });
    assert.equal(ok.nextCalled, true);
    assert.equal(ok.res.statusCode, 200);
  });
});

test('bot-or-admin routes accept a valid key, reject a wrong key, and otherwise require an admin session', async () => {
  await withKey('secret-key', async () => {
    assert.equal((await run(botOrAdminAuth, { 'x-api-key': 'secret-key' })).nextCalled, true);
    const wrong = await run(botOrAdminAuth, { 'x-api-key': 'nope' });
    assert.equal(wrong.nextCalled, false);
    assert.equal(wrong.res.statusCode, 401);
    const anonymous = await run(botOrAdminAuth, {});
    assert.equal(anonymous.nextCalled, false);
    assert.equal(anonymous.res.statusCode, 401);
  });
  await withKey(undefined, async () => {
    assert.equal((await run(botOrAdminAuth, { 'x-api-key': 'anything' })).res.statusCode, 401);
  });
});

const root = path.join(__dirname, '..');

test('no controller or service performs its own API key check', () => {
  for (const dir of ['controllers', 'services', 'routes']) {
    for (const file of fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith('.js'))) {
      const source = fs.readFileSync(path.join(root, dir, file), 'utf8');
      assert.equal(/N8N_API_KEY|x-api-key/i.test(source), false, `${dir}/${file} must use middleware/botAuth instead of an inline key check`);
    }
  }
});

// Routes that are intentionally open. Login must be public.
const OPEN_ROUTES = new Set(['authRoutes.js post /login']);
const GUARDS = new Set(['auth', 'botAuth', 'botOrAdminAuth']);

test('every route has an authentication guard, except login', () => {
  const unguarded = [];
  for (const file of fs.readdirSync(path.join(root, 'routes')).filter((name) => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(root, 'routes', file), 'utf8');
    if (/router\.use\(\s*auth\s*\)/.test(source)) continue;
    const pattern = /router\.(get|post|put|patch|delete)\(\s*(["'`])([^"'`]+)\2\s*,\s*([A-Za-z_]+)/g;
    let match;
    while ((match = pattern.exec(source))) {
      const [, method, , routePath, firstArgument] = match;
      if (!GUARDS.has(firstArgument) && !OPEN_ROUTES.has(`${file} ${method} ${routePath}`)) {
        unguarded.push(`${file} ${method} ${routePath}`);
      }
    }
  }
  assert.deepEqual(unguarded, []);
});

test('bot requests always use the configured hotel and ignore a restaurantId sent by the caller', async () => {
  await withKey('secret-key', async () => {
    const req = {
      cookies: {},
      body: { restaurantId: 'other-hotel' },
      query: { restaurantId: 'other-hotel' },
      get: (name) => ({ 'x-api-key': 'secret-key' })[name.toLowerCase()],
    };
    const res = { status() { return this; }, json() { return this; } };
    let nextCalled = false;
    botAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(req.restaurantId, require('../config/tenant').DEFAULT_RESTAURANT_ID);
    assert.notEqual(req.restaurantId, 'other-hotel');

    const mixed = { ...req, restaurantId: undefined };
    botOrAdminAuth(mixed, res, () => {});
    assert.equal(mixed.restaurantId, require('../config/tenant').DEFAULT_RESTAURANT_ID);
  });
});

test('no controller reads the hotel from the request body or query string', () => {
  const pattern = /(?:body|query)\??\.restaurantId|\{[^{}]*\brestaurantId\b[^{}]*\}\s*=\s*req\.(?:body|query)/;
  for (const file of fs.readdirSync(path.join(root, 'controllers')).filter((name) => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(root, 'controllers', file), 'utf8');
    assert.equal(pattern.test(source), false, `controllers/${file} must use req.restaurantId, not a value sent by the caller`);
  }
});
