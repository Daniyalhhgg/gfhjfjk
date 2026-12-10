const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { maskServerErrors, errorHandler, GENERIC_MESSAGE } = require('../middleware/safeErrors');

const logger = require('../utils/logger');

// The server writes errors through the shared logger; capture what it logs.
const captureErrors = async (callback) => {
  const original = logger.error;
  const lines = [];
  logger.error = (...args) => lines.push(args.join(' '));
  try { await callback(lines); } finally { logger.error = original; }
};

const makeRes = () => ({
  statusCode: 200,
  headersSent: false,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const req = { method: 'GET', originalUrl: '/api/bookings?phone=923001234567' };

test('a 500 JSON response hides the internal message and returns a reference id that is logged with the detail', async () => {
  await captureErrors((lines) => {
    const res = makeRes();
    maskServerErrors(req, res, () => {});
    res.status(500).json({ success: false, message: 'E11000 duplicate key collection: bookings index: phone_1 dup key', error: 'stack at Object.<anonymous>' });

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, GENERIC_MESSAGE);
    assert.match(res.body.referenceId, /^ERR-[0-9A-F]{8}$/);
    assert.equal(JSON.stringify(res.body).includes('E11000'), false);
    assert.equal(JSON.stringify(res.body).includes('stack'), false);
    assert.equal(lines.length, 1);
    assert.ok(lines[0].includes(res.body.referenceId));
    assert.ok(lines[0].includes('E11000'));
    assert.equal(lines[0].includes('923001234567'), false, 'the query string must not be logged');
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.equal(res.body.error.refId, res.body.referenceId);
  });
});

test('responses that are not 500 are left unchanged', () => {
  for (const [status, body] of [[200, { success: true, data: [1] }], [400, { success: false, message: 'Name is required' }], [503, { success: false, message: 'Could not verify the current support mode.' }]]) {
    const res = makeRes();
    maskServerErrors(req, res, () => {});
    res.status(status).json(body);
    assert.deepEqual(res.body, body);
  }
});

test('the error handler turns thrown errors into a generic 500 with a reference id', async () => {
  await captureErrors((lines) => {
    const res = makeRes();
    errorHandler(new Error('MongoServerError: connection <secret-host> refused'), req, res, () => {});
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.message, GENERIC_MESSAGE);
    assert.equal(JSON.stringify(res.body).includes('secret-host'), false);
    assert.ok(lines[0].includes('secret-host'));
  });
});

test('the error handler gives clear client errors for bad JSON, large bodies and blocked origins', () => {
  const cases = [
    [{ type: 'entity.parse.failed' }, 400, 'INVALID_JSON'],
    [{ type: 'entity.too.large' }, 413, 'PAYLOAD_TOO_LARGE'],
    [new Error('CORS not allowed'), 403, 'ORIGIN_NOT_ALLOWED'],
  ];
  for (const [error, status, code] of cases) {
    const res = makeRes();
    errorHandler(error, req, res, () => {});
    assert.equal(res.statusCode, status);
    assert.equal(res.body.code, code);
  }
});

test('server.js registers the masking middleware early and the error handler last', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const mask = source.indexOf('maskServerErrors');
  const firstRoute = source.indexOf("app.use('/api/auth'");
  const notFound = source.indexOf('Route not found');
  const handler = source.indexOf('.errorHandler');
  assert.ok(mask > -1 && mask < firstRoute, 'maskServerErrors must be registered before the routes');
  assert.ok(handler > notFound, 'errorHandler must be registered after the 404 handler');
});
