const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const client = require('../services/whatsappClient');

const withEnv = async (values, run) => {
  const saved = {};
  for (const key of Object.keys(values)) { saved[key] = process.env[key]; if (values[key] === undefined) delete process.env[key]; else process.env[key] = values[key]; }
  try { await run(); } finally { for (const key of Object.keys(saved)) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } }
};

test('the Graph URL uses WHATSAPP_API_VERSION and falls back to the default', async () => {
  await withEnv({ WHATSAPP_API_VERSION: 'v99.0' }, () => assert.equal(client.graphUrl('123/messages'), 'https://graph.facebook.com/v99.0/123/messages'));
  await withEnv({ WHATSAPP_API_VERSION: undefined }, () => assert.match(client.graphUrl('x'), /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/x$/));
});

test('sendText posts a text payload with the bearer token and a timeout', async () => {
  const original = axios.post;
  const calls = [];
  axios.post = async (url, payload, options) => { calls.push({ url, payload, options }); return { data: { messages: [{ id: 'wamid.1' }] } }; };
  try {
    await withEnv({ WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_ACCESS_TOKEN: 'tok', WHATSAPP_API_VERSION: 'v20.0' }, async () => {
      const response = await client.sendText('+92 300-1234567', 'Hello');
      assert.equal(response.data.messages[0].id, 'wamid.1');
    });
  } finally { axios.post = original; }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v20.0/555/messages');
  assert.equal(calls[0].payload.to, '923001234567');
  assert.equal(calls[0].payload.text.body, 'Hello');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.ok(calls[0].options.timeout > 0);
});

test('missing credentials fail before any request is made', async () => {
  const original = axios.post;
  let called = false;
  axios.post = async () => { called = true; return { data: {} }; };
  try {
    await withEnv({ WHATSAPP_PHONE_NUMBER_ID: undefined, WHATSAPP_ACCESS_TOKEN: undefined, WHATSAPP_TOKEN: undefined }, async () => {
      await assert.rejects(() => client.sendText('923001234567', 'Hi'), /credentials are not configured/);
    });
  } finally { axios.post = original; }
  assert.equal(called, false);
});

test('rate limits and gateway errors are retried, other errors are not', async () => {
  const waits = [];
  const wait = async (ms) => waits.push(ms);
  let attempts = 0;
  const result = await client.withRetry(async () => {
    attempts += 1;
    if (attempts < 3) { const error = new Error('limited'); error.response = { status: 429 }; throw error; }
    return 'ok';
  }, { wait });
  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
  assert.deepEqual(waits, [500, 1000]);

  let tries = 0;
  await assert.rejects(() => client.withRetry(async () => { tries += 1; const error = new Error('bad'); error.response = { status: 400 }; throw error; }, { wait }), /bad/);
  assert.equal(tries, 1);
});

test('describeError reads the reason Meta gave', () => {
  const error = new Error('Request failed');
  error.response = { status: 400, data: { error: { code: 131047, message: 'Re-engagement message' } } };
  assert.deepEqual(client.describeError(error), { status: 400, metaCode: 131047, message: 'Re-engagement message' });
});

test('only the WhatsApp client talks to graph.facebook.com', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!['node_modules', 'test', '.git'].includes(entry.name)) walk(rel); continue; }
      if (!entry.name.endsWith('.js') || rel === 'services/whatsappClient.js') continue;
      if (fs.readFileSync(path.join(root, rel), 'utf8').includes('graph.facebook.com')) offenders.push(rel);
    }
  };
  ['controllers', 'services', 'utils', 'middleware', 'routes', 'realtime', 'config'].forEach(walk);
  assert.deepEqual(offenders, []);
});
