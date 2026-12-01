const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const defaultPrompt = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "config", "defaultAgentPrompt.json"),
  "utf8",
)).prompt;
const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const workflowPrompt = workflow.nodes.find((node) => node.name === "AI Agent (the brain)")
  .parameters.options.systemMessage;

test("the default prompt asks the AI to understand replies from the conversation context", () => {
  assert.match(defaultPrompt, /immediately preceding question/i);
  assert.match(defaultPrompt, /latest unanswered question/i);
  assert.match(defaultPrompt, /do not reveal private reasoning/i);
  assert.match(defaultPrompt, /instead of requiring exact keywords/i);
  assert.match(defaultPrompt, /do not treat every "no" as a booking refusal/i);
  assert.match(defaultPrompt, /"nahi" or "sab 5 saal se baray hain".*means zero/i);
  assert.match(defaultPrompt, /carry the exact range from your latest availability reply through the quote and booking JSON/i);
  assert.match(defaultPrompt, /booking most recently created or discussed in the immediate conversation as active/i);
  assert.match(defaultPrompt, /unless the CRM workflow confirms it/i);
});

test("the default prompt keeps service media, offers and room photos scoped", () => {
  assert.match(defaultPrompt, /named service's details or menu.*exact service's configured media automatically/i);
  assert.match(defaultPrompt, /question only about an offer gets only that service's current offer, not the full menu/i);
  assert.match(defaultPrompt, /send one room photo with details by default and all room photos only when explicitly requested/i);
  assert.match(defaultPrompt, /if it has no matching media, do not claim it was sent or say the team will share it/i);
});

test("the active workflow applies conversation reasoning rules to every request", () => {
  assert.match(workflowPrompt, /applies to every request, not only bookings/i);
  assert.match(workflowPrompt, /short replies, negation, ages and quantities by meaning/i);
  assert.match(workflowPrompt, /do not confuse a child-count answer with refusing a booking/i);
  assert.match(workflowPrompt, /unless the CRM workflow confirms it/i);
});

test("the agent cannot read incoming pictures and only hands off after customer consent", () => {
  for (const prompt of [defaultPrompt, workflowPrompt]) {
    assert.match(prompt, /cannot view or read any image/i);
    assert.match(prompt, /immediate context of that offer/i);
    assert.match(prompt, /human support is available/i);
    assert.match(prompt, /If support is unavailable, say so/i);
    assert.match(prompt, /output exactly \*\*\*HUMAN_HANDOFF\*\*\*/);
    assert.match(prompt, /pending booking exists and recent chat shows that the bot requested proof/i);
  }
  assert.match(workflowPrompt, /messageType and hasMedia identify customer-sent media/i);
});
