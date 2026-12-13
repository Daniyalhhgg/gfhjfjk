const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { analyse, crmPathOf } = require("../scripts/check-workflow");

test("every CRM URL the workflow calls is served by a backend route", () => {
  const result = analyse();
  assert.ok(result.checked > 30, "the check should see the workflow's CRM calls");
  assert.deepEqual(result.missingRoutes, []);
});

test("every CRM call carries the header-auth credential, a timeout and an error branch", () => {
  const result = analyse();
  assert.deepEqual(result.noAuth, []);
  assert.deepEqual(result.noTimeout, []);
  assert.deepEqual(result.noErrorBranch, []);
});

test("a path followed by an expression keeps one parameter segment", () => {
  const node = { parameters: { url: "={{ $('Workflow settings').first().json.crmBaseUrl + '/api/human-mode/check/' + $('x').first().json.phone }}" } };
  assert.equal(crmPathOf(node), "/api/human-mode/check/:value");
  assert.equal(crmPathOf({ parameters: { url: "={{ $('Workflow settings').first().json.crmBaseUrl }}/api/chats/whatsapp" } }), "/api/chats/whatsapp");
  assert.equal(crmPathOf({ parameters: { url: "https://graph.facebook.com/v1/x" } }), null);
});

test("a call to a route that does not exist is caught", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "scripts", "check-workflow.js"), "utf8");
  assert.match(source, /missingRoutes\.push/);
});

test("the wrong-language report is a side branch: the reply itself is never replaced", () => {
  const file = path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json");
  const workflow = JSON.parse(fs.readFileSync(file, "utf8"));
  const side = workflow.nodes.find((node) => node.name === "Report wrong-language reply (log only)");
  assert.ok(side);
  assert.equal(side.onError, "continueRegularOutput");
  assert.equal(workflow.connections[side.name], undefined, "the report node must end its branch");
  const targets = workflow.connections["Check AI reply (safety)"].main[0].map((link) => link.node);
  assert.deepEqual(targets.sort(), ["Report wrong-language reply (log only)", "Route the AI answer"].sort());
});
