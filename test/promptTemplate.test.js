const test = require("node:test");
const assert = require("node:assert/strict");
const defaultConfig = require("../config/defaultAgentPrompt.json");
const template = require("../services/promptTemplate");
const { buildLiveAgentPrompt } = require("../controllers/agentPromptController");

const values = { HOTEL_NAME: "Sea View Hotel", ADVANCE_PERCENT: 30, CURRENCY: "AED", CATEGORIES: "Brunch, Spa Day", LANGUAGE: "English", TODAY: "2027-02-03" };

test("the built-in prompt is a template and holds no hotel facts", () => {
  const prompt = defaultConfig.prompt;
  for (const name of ["HOTEL_NAME", "ADVANCE_PERCENT", "CATEGORIES", "CURRENCY", "LANGUAGE", "TODAY"]) assert.ok(prompt.includes(`{{${name}}}`), name);
  assert.ok(!prompt.includes("d'GATES"));
  assert.ok(!/\b20%/.test(prompt));
  assert.ok(!prompt.includes("Supported categories (use the exact live CRM name): Hi-Tea"));
  assert.deepEqual(template.unknownPlaceholders(prompt), []);
});

test("placeholders are filled and unknown ones are reported", () => {
  const filled = template.fillPrompt("Welcome to {{HOTEL_NAME}}. {{ADVANCE_PERCENT}}% advance. {{ TYPO }}", values);
  assert.equal(filled, "Welcome to Sea View Hotel. 30% advance. {{ TYPO }}");
  assert.deepEqual(template.unknownPlaceholders("{{HOTEL_NAME}} {{TYPO}} {{OTHER}}"), ["TYPO", "OTHER"]);
});

test("changing the advance percentage or the services changes the live prompt", () => {
  const first = buildLiveAgentPrompt({ content: defaultConfig.prompt, delayMinutes: 1440, livePolicy: "policy", agents: [], values });
  assert.ok(first.includes("the exact 30% advance"));
  assert.ok(first.includes("Services that can be booked now (use these exact names): Brunch, Spa Day."));
  assert.ok(first.includes("Sea View Hotel"));
  const second = buildLiveAgentPrompt({ content: defaultConfig.prompt, delayMinutes: 1440, livePolicy: "policy", agents: [], values: { ...values, ADVANCE_PERCENT: 50, CATEGORIES: "Brunch" } });
  assert.ok(second.includes("the exact 50% advance"));
  assert.ok(!second.includes("Spa Day"));
});

test("a prompt saved before it became a template still follows the live facts", () => {
  const old = "You are the concierge of Old Name. Supported categories: A, B. The 20% advance applies.";
  const live = buildLiveAgentPrompt({ content: old, delayMinutes: 1440, livePolicy: "policy", agents: [], values });
  assert.ok(live.includes("LIVE HOTEL FACTS (authoritative"));
  assert.ok(live.includes("Brunch, Spa Day"));
});

test("only the unchanged previous built-in prompt counts as a legacy default", () => {
  assert.equal(template.isLegacyDefault("a prompt staff wrote"), false);
  assert.equal(template.isLegacyDefault(defaultConfig.prompt), false);
});
