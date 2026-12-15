const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const byName = Object.fromEntries(workflow.nodes.map((node) => [node.name, node]));
const connections = workflow.connections;

test("every connection points to a node that exists", () => {
  for (const [from, outputs] of Object.entries(connections)) {
    assert.ok(byName[from], `source ${from}`);
    for (const branches of Object.values(outputs)) {
      for (const branch of branches) for (const target of branch) assert.ok(byName[target.node], `${from} -> ${target.node}`);
    }
  }
});

test("when the AI fails the customer gets a holding message and the team is asked", () => {
  const agent = byName["AI Agent (the brain)"];
  assert.equal(agent.onError, "continueErrorOutput");
  const failureBranch = connections["AI Agent (the brain)"].main[1].map((target) => target.node);
  assert.deepEqual(failureBranch.sort(), ["Report AI failure to CRM", "Write holding reply (AI failed)"]);
  assert.deepEqual(connections["Write holding reply (AI failed)"].main[0].map((target) => target.node), ["Reply: holding message (AI failed)"]);
  assert.match(byName["Write holding reply (AI failed)"].parameters.jsonBody, /holding_reply/);
});

// An execution failed because the AI answered with nothing and WhatsApp refused the empty message
// ("text.body is required"). An empty answer must take the same path as an AI failure.
test("an empty AI answer gets the holding message and a request for the team, never an empty WhatsApp message", () => {
  assert.deepEqual(connections["AI Agent (the brain)"].main[0].map((target) => target.node), ["AI gave an answer?"]);
  const check = byName["AI gave an answer?"];
  assert.match(check.parameters.conditions.conditions[0].leftValue, /\$json\.output/);
  assert.match(check.parameters.conditions.conditions[0].leftValue, /trim\(\)\.length > 0/);
  const [answered, empty] = connections["AI gave an answer?"].main.map((branch) => branch.map((target) => target.node).sort());
  assert.deepEqual(answered, ["Check AI reply (safety)"]);
  assert.deepEqual(empty, ["Report AI failure to CRM", "Write holding reply (AI failed)"]);
});

// When the AI cannot reply (usage limit, service down, empty answer) the team must know it was the bot that failed.
test("an AI failure opens a 'Bot could not reply' request and the staff alert says the bot failed", () => {
  const report = byName["Report AI failure to CRM"];
  assert.match(report.parameters.url, /\/api\/agent-requests\/from-whatsapp$/);
  assert.match(report.parameters.jsonBody, /reason: 'bot_error'/);
  assert.equal(report.onError, "continueRegularOutput");
  assert.deepEqual(connections["Report AI failure to CRM"].main[0].map((target) => target.node), ["Reply: connecting you to a person"]);
  const alert = byName["Alert CS team on WhatsApp"].parameters.textBody;
  assert.match(alert, /\$\('Report AI failure to CRM'\)\.isExecuted/);
  assert.match(alert, /Bot could not reply - please take over/);
  assert.match(alert, /Customer needs a human agent/);
});

test("the hand-off check sends the customer's language, so the support hours come in that language", () => {
  assert.match(byName["Evaluate dynamic handoff rules"].parameters.jsonBody, /language: \(\(\(\$\('Resolve customer language'\)/);
});

// A customer wrote "Mujy menu 1 chahye" during a wedding booking and got the whole wedding menu again instead of the
// quote: choosing a numbered menu or package is a booking answer, not a request to see the menu.
test("choosing a numbered menu or package continues the booking instead of resending the menu", () => {
  const rule = byName["Route the AI answer"].parameters.rules.values[2].conditions.conditions[0].leftValue;
  const pattern = rule.match(/const picksAPackage = (\/.*?\/i)\.test\(user\) && !(\/.*?\/i)\.test\(user\);/);
  assert.ok(pattern, "the details rule knows when a package is chosen");
  const picks = (text) => eval(pattern[1]).test(text) && !eval(pattern[2]).test(text);
  for (const text of ["Mujy menu 1 chahye", "Ok menu 1 thik ha", "package 2", "Menu no. 3 final"]) assert.equal(picks(text), true, text);
  for (const text of ["menu 1 ki details bhejo", "menu dikhao", "show me menu 2 pictures", "wedding menu"]) assert.equal(picks(text), false, text);
  assert.match(rule, /asksForDetails && hasService && !picksAPackage/);
});

test("every message sent to a customer is retried", () => {
  const sends = workflow.nodes.filter((node) => node.type === "n8n-nodes-base.whatsApp" && node.parameters.operation === "send");
  assert.ok(sends.length >= 15);
  for (const node of sends) assert.equal(node.retryOnFail, true, node.name);
});

test("the CRM data loaders are retried", () => {
  for (const name of ["Load services", "Load menus and prices", "Load room types", "Load customer bookings and payments", "Load upcoming availability"]) {
    assert.equal(byName[name].retryOnFail, true, name);
  }
});

test("a failed read-receipt or chat-history save never stops the reply", () => {
  for (const name of ["Mark as read (normal reply)", "Mark as read (hand-off)", "Save chat in CRM", "Send menu pictures", "Save message for the agent (bot stays silent)"]) {
    assert.equal(byName[name].onError, "continueRegularOutput", name);
  }
});

// Execution 3 failed because "Workflow settings" dropped the WhatsApp message: "Read message details" reads
// $json.messages and $json.metadata, so the node before it must pass its input through.
test("Workflow settings passes the WhatsApp message on to Read message details", () => {
  assert.equal(byName["Workflow settings"].parameters.includeOtherFields, true);
  assert.deepEqual(workflow.connections["Workflow settings"].main[0].map((link) => link.node), ["Read message details"]);
});

test("the restaurant id is written once, in the node Workflow settings", () => {
  const holders = workflow.nodes.filter((node) => JSON.stringify(node.parameters).includes("restaurant-1")).map((node) => node.name);
  assert.deepEqual(holders, ["Workflow settings"]);
});
