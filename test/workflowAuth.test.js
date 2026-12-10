const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflowFile = path.join(__dirname, '..', 'n8n-workflows', "Hotel d'GATES - WhatsApp AI Booking Bot.json");
const workflow = JSON.parse(fs.readFileSync(workflowFile, 'utf8').replace(/^﻿/, ''));

const crmCalls = workflow.nodes.filter((node) => (
  node.type === 'n8n-nodes-base.httpRequest'
  && /\/api\//.test(String(node.parameters && node.parameters.url))
));

test('the workflow calls the CRM backend from at least one node', () => {
  assert.ok(crmCalls.length > 0);
});

test('every workflow node that calls the CRM API sends the bot header-auth credential', () => {
  const missing = crmCalls
    .filter((node) => node.parameters.authentication !== 'genericCredentialType'
      || node.parameters.genericAuthType !== 'httpHeaderAuth'
      || !(node.credentials && node.credentials.httpHeaderAuth))
    .map((node) => node.name);
  assert.deepEqual(missing, []);
});
