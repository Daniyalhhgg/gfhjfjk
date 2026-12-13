const test = require('node:test');
const assert = require('node:assert/strict');
const { checkEnv, assertEnv } = require('../config/env');

const complete = {
  MONGODB_URI: 'mongodb://localhost/test',
  JWT_SECRET: 'a-long-enough-secret-value',
  WHATSAPP_ACCESS_TOKEN: 'token',
  WHATSAPP_PHONE_NUMBER_ID: '123',
  N8N_API_KEY: 'bot-key',
};

test('a complete environment has no errors', () => {
  assert.deepEqual(checkEnv(complete).errors, []);
});

test('each missing required key is reported by name', () => {
  for (const key of Object.keys(complete)) {
    const env = { ...complete };
    delete env[key];
    const { errors } = checkEnv(env);
    assert.ok(errors.some((line) => line.startsWith(`${key} is missing`)), `${key} should be reported`);
  }
});

test('WHATSAPP_TOKEN is accepted in place of WHATSAPP_ACCESS_TOKEN', () => {
  const env = { ...complete, WHATSAPP_TOKEN: 'token' };
  delete env.WHATSAPP_ACCESS_TOKEN;
  assert.deepEqual(checkEnv(env).errors, []);
});

test('a short JWT secret is rejected and blank values count as missing', () => {
  assert.ok(checkEnv({ ...complete, JWT_SECRET: 'short' }).errors.some((line) => line.includes('too short')));
  assert.ok(checkEnv({ ...complete, MONGODB_URI: '   ' }).errors.some((line) => line.startsWith('MONGODB_URI is missing')));
});

test('recommended keys only produce warnings', () => {
  const { errors, warnings } = checkEnv(complete);
  assert.equal(errors.length, 0);
  assert.ok(warnings.some((line) => line.startsWith('ALLOWED_ORIGINS')));
});

test('assertEnv prints a readable message and exits when a key is missing', () => {
  const printed = [];
  let exitCode = null;
  const log = { warn: () => {}, error: (line) => printed.push(line) };
  assertEnv({}, { log, exit: (code) => { exitCode = code; } });
  assert.equal(exitCode, 1);
  assert.ok(printed.some((line) => line.includes('MONGODB_URI')));
});

test('assertEnv returns true and does not exit for a complete environment', () => {
  let exited = false;
  const ok = assertEnv(complete, { log: { warn: () => {}, error: () => {} }, exit: () => { exited = true; } });
  assert.equal(ok, true);
  assert.equal(exited, false);
});

// P10.1: staging refuses the production database.
test('a staging server with the production database host refuses to start', () => {
  const staging = { ...complete, NODE_ENV: 'staging', PRODUCTION_DB_HOSTS: 'prodcluster.abc12.mongodb.net' };
  assert.deepEqual(checkEnv({ ...staging, MONGODB_URI: 'mongodb+srv://user:pass@stagingcluster.abc12.mongodb.net/hotel_bot' }).errors, []);
  const clash = checkEnv({ ...staging, MONGODB_URI: 'mongodb+srv://user:pass@ProdCluster.abc12.mongodb.net/hotel_bot?retryWrites=true' }).errors;
  assert.ok(clash.some((line) => line.includes('production database (prodcluster.abc12.mongodb.net)')));
  assert.equal(clash.join(' ').includes('pass'), false, 'the password is never printed');
  const missing = checkEnv({ ...complete, NODE_ENV: 'staging' }).errors;
  assert.ok(missing.some((line) => line.startsWith('PRODUCTION_DB_HOSTS is missing')));
  assert.deepEqual(checkEnv({ ...complete, NODE_ENV: 'production' }).errors, [], 'only staging is checked');
});

test('replica-set connection strings are read host by host', () => {
  const { mongoHosts } = require('../config/env');
  assert.deepEqual(mongoHosts('mongodb://u:p@a.example.com:27017,b.example.com:27018/db?replicaSet=rs0'), ['a.example.com', 'b.example.com']);
  assert.deepEqual(mongoHosts('not a uri'), []);
});
