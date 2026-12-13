const test = require("node:test");
const assert = require("node:assert/strict");
const team = require("../services/agentTeam");
const { DUTIES } = require("../config/agentDuties");
const { fillPrompt, PLACEHOLDERS, unknownPlaceholders } = require("../services/promptTemplate");
const Setting = require("../models/Setting");
const MessageTemplate = require("../models/MessageTemplate");
const templates = require("../services/messageTemplates");

const fullTeam = () => [
  { id: "daniyal", name: "Daniyal", role: "Guest chat", duties: ["conversation", "handoff", "broadcast"], introLine: { en: "I'm Daniyal, I'll look after your questions." } },
  { id: "sana", name: "Sana", role: "Bookings", duties: ["booking", "payment", "events"], introLine: { en: "I'm Sana from bookings.", roman: "Main Sana hoon, bookings se." } },
  { id: "remy", name: "Remy", role: "Follow-up", duties: ["follow_up", "reporting"] },
];

test("every duty has exactly one owner, and an unowned or shared duty is refused", () => {
  assert.doesNotThrow(() => team.validateDuties(fullTeam()));
  const missing = fullTeam(); missing[2].duties = ["reporting"];
  assert.throws(() => team.validateDuties(missing), (error) => error.code === "AGENT_DUTY_UNASSIGNED" && error.details.duty === "follow_up");
  const shared = fullTeam(); shared[2].duties.push("booking");
  assert.throws(() => team.validateDuties(shared), (error) => error.code === "AGENT_DUTY_CONFLICT" && error.details.duty === "booking");
  assert.equal(DUTIES.length, 8);
});

test("an inactive agent owns nothing, so its duties must move first", () => {
  const list = fullTeam(); list[1].active = false;
  assert.throws(() => team.validateDuties(list), (error) => error.code === "AGENT_DUTY_UNASSIGNED");
});

test("renaming the booking owner changes who signs booking messages; the conversation owner is the bot's name", () => {
  const list = fullTeam();
  assert.equal(team.agentVars(list, "booking").AGENT_NAME, "Sana");
  assert.equal(team.agentVars(list, "conversation").AGENT_NAME, "Daniyal");
  list[1].name = "Hira";
  assert.equal(team.agentVars(list, "booking").AGENT_NAME, "Hira");
  assert.equal(team.agentVars(list, "payment").AGENT_ROLE, "Bookings");
});

test("a team saved before duties existed keeps its conversation agent and nothing else", () => {
  const legacy = [{ name: "Sana", role: "Query Handling", pages: ["inquiries"] }, { name: "Remy", role: "Follow-up", pages: ["Reminderspage"] }];
  assert.equal(team.ownerOf(legacy, "conversation").name, "Sana");
  assert.equal(team.ownerOf(legacy, "booking"), null);
  assert.doesNotThrow(() => team.validateDuties(legacy));
  assert.equal(team.agentVars(legacy, "booking").AGENT_NAME, "Sana");
  assert.equal(team.ownerOf([], "conversation"), null);
});

test("team_voice introduces the new agent once; single_voice never does", () => {
  const list = fullTeam();
  assert.equal(team.handOverLine({ agents: list, fromDuty: "conversation", toDuty: "booking", language: "en" }), "I'm Sana from bookings.");
  assert.equal(team.handOverLine({ agents: list, fromDuty: "conversation", toDuty: "booking", language: "roman" }), "Main Sana hoon, bookings se.");
  assert.equal(team.handOverLine({ agents: list, fromDuty: "booking", toDuty: "payment", language: "en" }), "");
  assert.equal(team.handOverLine({ agents: list, fromDuty: "conversation", toDuty: "booking", language: "en", style: "single_voice" }), "");
});

test("the team summary and the page preview say who handles what", () => {
  assert.match(team.teamSummary(fullTeam()), /Sana \(Bookings\): booking — .*payment — .*events/);
  const rows = team.previewRows(fullTeam());
  assert.equal(rows.find((row) => row.duty === "conversation").agent, "Daniyal");
  assert.equal(rows.find((row) => row.duty === "booking").agent, "Sana");
});

test("the prompt knows the agent placeholders", () => {
  for (const name of ["AGENT_NAME", "AGENT_ROLE", "AGENT_TEAM", "HANDOVER_STYLE", "FOLLOW_UP_DELAY", "TIMEZONE"]) assert.ok(PLACEHOLDERS.some((item) => item.name === name), name);
  assert.deepEqual(unknownPlaceholders("You are {{AGENT_NAME}}, {{AGENT_ROLE}}. {{AGENT_TEAM}}"), []);
  assert.equal(fillPrompt("I am {{AGENT_NAME}}", { AGENT_NAME: "Daniyal" }), "I am Daniyal");
});

test("a message template is signed by the owner of its duty", async () => {
  const original = { find: MessageTemplate.find, findOne: Setting.findOne };
  MessageTemplate.find = () => ({ lean: async () => [{ key: "booking_confirmed_test", duty: "booking", active: true, texts: { en: "Confirmed by {{AGENT_NAME}} ({{AGENT_ROLE}})." } }] });
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ aiAgents: fullTeam() }) }) });
  templates.clearTemplateCache();
  try {
    const result = await templates.renderMessage("booking_confirmed_test", "en", {}, { restaurantId: "hotel-agent-test" });
    assert.equal(result.text, "Confirmed by Sana (Bookings).");
  } finally {
    MessageTemplate.find = original.find; Setting.findOne = original.findOne; templates.clearTemplateCache();
  }
});

test("the schema accepts agents with duties and any safe id", () => {
  const setting = new Setting({ restaurantId: "h", aiAgents: fullTeam().map((agent) => ({ ...agent, pages: ["chat"] })) });
  assert.equal(setting.validateSync(), undefined);
});

test("the live prompt carries the agent team and, when asked, the customer brief", () => {
  const { buildLiveAgentPrompt } = require("../controllers/agentPromptController");
  const withBrief = buildLiveAgentPrompt({ content: "Template", delayMinutes: 1440, livePolicy: "Policy", agents: fullTeam(), brief: { phone: "923001234567", profile: { name: "Sara" }, staffNotes: [{ text: "Corner table promised" }], cautions: [] } });
  assert.match(withBrief, /<agent_team>[\s\S]*Sana \(Bookings\)[\s\S]*<\/agent_team>/);
  assert.match(withBrief, /<customer_brief>[\s\S]*Corner table promised[\s\S]*<\/customer_brief>/);
  const without = buildLiveAgentPrompt({ content: "Template", delayMinutes: 1440, livePolicy: "Policy", agents: fullTeam() });
  assert.doesNotMatch(without, /<customer_brief>/);
});
