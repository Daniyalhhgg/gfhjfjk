const test = require('node:test');
const assert = require('node:assert/strict');
const { scan, compare, unknownCodes } = require('../scripts/check-hardcoded');
const baseline = require('../scripts/hardcoded-baseline.json');

test('the codebase has no more hardcoded values than the recorded baseline', () => {
  const { counts } = scan();
  const { over } = compare(counts, baseline);
  assert.deepEqual(over, []);
});

test('the guard fails when a literal is added back', () => {
  const { over } = compare({ 'controllers/newFile.js': { 'restaurant-1': 1 } }, baseline);
  assert.equal(over.length, 1);
  assert.equal(over[0].rule, 'restaurant-1');
});

test('unknown error codes are detected', () => {
  assert.deepEqual(unknownCodes("throw new AppError('MADE_UP_CODE')"), ['MADE_UP_CODE']);
  assert.deepEqual(unknownCodes("throw new AppError('NOT_FOUND')"), []);
});
