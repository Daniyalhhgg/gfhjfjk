const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AppError = require('../errors/AppError');
const { ERROR_CATALOG, isKnownCode } = require('../errors/catalog');
const { errorHandler } = require('../middleware/safeErrors');
const logger = require('../utils/logger');

const makeRes = () => ({
  statusCode: 200,
  headersSent: false,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const req = { method: 'POST', originalUrl: '/api/bookings' };

test('every catalogue entry is complete', () => {
  for (const [code, entry] of Object.entries(ERROR_CATALOG)) {
    assert.match(code, /^[A-Z][A-Z0-9_]+$/);
    assert.ok(['info', 'warning', 'error', 'critical'].includes(entry.severity), code);
    assert.ok(Number.isInteger(entry.httpStatus), code);
    assert.ok(entry.actionKey && entry.message, code);
  }
});

test('AppError carries the catalogue status and rejects unknown codes', () => {
  const error = new AppError('NOT_FOUND');
  assert.equal(error.httpStatus, 404);
  assert.equal(error.code, 'NOT_FOUND');
  assert.throws(() => new AppError('NOT_A_REAL_CODE'), /Unknown error code/);
});

test('the error handler returns the catalogue shape for an AppError', () => {
  const res = makeRes();
  errorHandler(new AppError('VALIDATION_FAILED', { message: 'Guests must be a number.' }), req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, 'VALIDATION_FAILED');
  assert.equal(res.body.message, 'Guests must be a number.');
  assert.equal(res.body.error.severity, 'warning');
  assert.match(res.body.error.refId, /^ERR-[0-9A-F]{8}$/);
});

test('a server-side AppError is logged with its reference id', () => {
  const original = logger.error;
  const lines = [];
  logger.error = (...args) => lines.push(args.join(' '));
  try {
    const res = makeRes();
    errorHandler(new AppError('DATABASE_UNAVAILABLE', { message: 'secret detail' }), req, res, () => {});
    assert.equal(res.statusCode, 503);
    assert.ok(lines[0].includes(res.body.referenceId));
  } finally { logger.error = original; }
});

test('code that names an error code uses one the catalogue knows', () => {
  const root = path.join(__dirname, '..');
  const unknown = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(rel); continue; }
      if (!entry.name.endsWith('.js')) continue;
      const source = fs.readFileSync(path.join(root, rel), 'utf8');
      for (const pattern of [/new AppError\(\s*['"]([A-Z0-9_]+)['"]/g, /\bcode:\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g]) {
        let match;
        while ((match = pattern.exec(source)) !== null) if (!isKnownCode(match[1])) unknown.push(`${rel}: ${match[1]}`);
      }
    }
  };
  ['controllers', 'services', 'middleware', 'routes', 'utils', 'errors'].forEach(walk);
  assert.deepEqual(unknown, []);
});
