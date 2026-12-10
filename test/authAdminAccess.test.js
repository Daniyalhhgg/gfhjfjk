const test = require('node:test');
const assert = require('node:assert/strict');
const Admin = require('../models/Admin');
const authRoutes = require('../routes/authRoutes');
const authController = require('../controllers/authController');
const requireRole = require('../middleware/requireRole');
const adminController = require('../controllers/adminController');
const { createLoginRateLimiter } = require('../middleware/loginRateLimiter');

const mockResponse = () => {
  const handlers = {};
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(body) { this.body = body; return this; },
    on(event, handler) { handlers[event] = handler; },
    finish() { if (handlers.finish) handlers.finish(); },
  };
};

const routePaths = (router) => router.stack.filter((layer) => layer.route)
  .map((layer) => `${Object.keys(layer.route.methods)[0]} ${layer.route.path}`);

test('public registration is not exposed and the controller no longer exports it', () => {
  assert.equal(routePaths(authRoutes).includes('post /register'), false);
  assert.equal(authController.register, undefined);
});

test('requireRole lets admins through and blocks managers', () => {
  let nextCalled = 0;
  const next = () => { nextCalled += 1; };
  const guard = requireRole('admin');

  guard({ admin: { role: 'admin' } }, mockResponse(), next);
  assert.equal(nextCalled, 1);

  const res = mockResponse();
  guard({ admin: { role: 'manager' } }, res, next);
  assert.equal(nextCalled, 1);
  assert.equal(res.statusCode, 403);

  const anonymous = mockResponse();
  guard({}, anonymous, next);
  assert.equal(anonymous.statusCode, 403);
});

test('createAdmin validates input, rejects duplicates and uses the creator property', async () => {
  const originalFindOne = Admin.findOne;
  const originalSave = Admin.prototype.save;
  let saved;
  Admin.prototype.save = async function save() { saved = this; return this; };
  Admin.findOne = async () => null;
  const creator = { restaurantId: 'property-a', role: 'admin' };

  try {
    const weak = mockResponse();
    await adminController.createAdmin({ admin: creator, body: { name: 'A', email: 'a@b.co', password: '123' } }, weak);
    assert.equal(weak.statusCode, 400);
    assert.equal(weak.body.code, 'ADMIN_WEAK_PASSWORD');

    const badRole = mockResponse();
    await adminController.createAdmin({ admin: creator, body: { name: 'A', email: 'a@b.co', password: 'longenough1', role: 'owner' } }, badRole);
    assert.equal(badRole.statusCode, 400);

    const ok = mockResponse();
    await adminController.createAdmin({
      admin: creator,
      body: { name: 'New Staff', email: 'New@Example.com', password: 'longenough1', restaurantId: 'someone-else' },
    }, ok);
    assert.equal(ok.statusCode, 201);
    assert.equal(ok.body.admin.email, 'new@example.com');
    assert.equal(ok.body.admin.role, 'manager');
    assert.equal(saved.restaurantId, 'property-a');
    assert.equal(Object.prototype.hasOwnProperty.call(ok.body.admin, 'password'), false);

    Admin.findOne = async () => ({ _id: 'existing' });
    const duplicate = mockResponse();
    await adminController.createAdmin({ admin: creator, body: { name: 'A', email: 'a@b.co', password: 'longenough1' } }, duplicate);
    assert.equal(duplicate.statusCode, 409);
  } finally {
    Admin.findOne = originalFindOne;
    Admin.prototype.save = originalSave;
  }
});

test('login limiter blocks the sixth wrong attempt with 429 and unlocks after the lock time', () => {
  let clock = 1000000;
  const limiter = createLoginRateLimiter({ maxFailures: 5, windowMs: 900000, lockMs: 900000, now: () => clock });
  const attempt = (email, status) => {
    const res = mockResponse();
    let passed = false;
    limiter({ ip: '1.1.1.1', body: { email } }, res, () => { passed = true; });
    if (passed) { res.statusCode = status; res.finish(); }
    return res;
  };

  for (let i = 0; i < 5; i += 1) {
    assert.equal(attempt("Staff@Example.com", 401).statusCode, 401);
  }
  const blocked = attempt('staff@example.com', 401);
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['Retry-After']) > 0);

  // The same IP is blocked even with a different email.
  assert.equal(attempt('other@example.com', 200).statusCode, 429);

  clock += 900001;
  assert.notEqual(attempt('staff@example.com', 200).statusCode, 429);
});
