const test = require("node:test");
const assert = require("node:assert/strict");
const SupportSettings = require("../models/SupportSettings");
const AgentRequest = require("../models/AgentRequest");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const dashboard = require("../services/dashboardNotificationService");
const templates = require("../services/messageTemplates");
const { formatSupportHours, DEFAULT_SETTINGS } = require("../services/supportSettings");

// Stand-ins so no database is needed. They must be in place before the controllers are loaded.
Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" } }) }) });
MessageTemplate.find = () => ({ lean: async () => [] });
dashboard.publishDashboardNotification = async () => null;
const supportController = require("../controllers/supportSettingsController");
const agentController = require("../controllers/agentRequestController");

const week = (modeOf) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, mode: modeOf(day), startTime: "10:00", endTime: "17:00" }));
const todayInPakistan = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Karachi" })).getDay();
// Support is closed today and open on every other day, so "now" is always outside support hours.
const closedToday = () => week((day) => (day === todayInPakistan() ? "closed" : "custom"));

const fakeResponse = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};

test("support hours are written per day group, Monday first, in the customer's language", () => {
  const settings = { supportAvailabilityMode: "scheduled", supportWeeklySchedule: week((day) => (day === 0 ? "closed" : "custom")) };
  assert.equal(formatSupportHours(settings, "en"), "Monday–Saturday 10:00 AM–5:00 PM");
  assert.equal(formatSupportHours(settings, "roman"), "Monday–Saturday 10:00 AM–5:00 PM");
  assert.match(formatSupportHours(settings, "ur"), /^پیر–ہفتہ 10:00 AM–5:00 PM$/);
  const mixed = { supportAvailabilityMode: "scheduled", supportWeeklySchedule: week((day) => (day === 2 ? "all_day" : day === 0 ? "closed" : "custom")) };
  assert.equal(formatSupportHours(mixed, "en"), "Monday 10:00 AM–5:00 PM, Tuesday 12:00 AM–11:59 PM, Wednesday–Saturday 10:00 AM–5:00 PM");
  assert.equal(formatSupportHours({ supportAvailabilityMode: "always" }, "en"), "");
  assert.equal(formatSupportHours({ supportAvailabilityMode: "unavailable" }, "en"), "");
});

test("outside support hours the customer is told when the team is available, in English, Roman Urdu and Urdu", async () => {
  templates.clearTemplateCache();
  SupportSettings.findOne = () => ({ lean: async () => ({ supportAvailabilityMode: "scheduled", supportWeeklySchedule: closedToday(), requestDetectionEnabled: false, customKeywordsEnabled: false }) });
  const answers = {};
  for (const language of ["en", "roman", "ur"]) {
    const res = fakeResponse();
    await supportController.evaluateHandoff({ body: { phone: "923001234567", message: "I need a human agent", language }, restaurantId: "restaurant-1" }, res);
    assert.equal(res.body.humanHandoffAvailable, false);
    answers[language] = res.body.supportUnavailableMessage;
  }
  assert.match(answers.en, /^Our support team is not available right now\. Team hours: .*10:00 AM–5:00 PM.*\(Pakistan time\)/);
  assert.match(answers.roman, /^Abhi hamari support team available nahi hai\. Team ke auqaat: .*10:00 AM–5:00 PM/);
  assert.match(answers.ur, /ٹیم کے اوقات: .*10:00 AM–5:00 PM/);
});

test("a support message written by staff is kept and the hours line is added after it", async () => {
  templates.clearTemplateCache();
  SupportSettings.findOne = () => ({ lean: async () => ({
    supportAvailabilityMode: "scheduled", supportWeeklySchedule: closedToday(), requestDetectionEnabled: false, customKeywordsEnabled: false,
    supportUnavailableMessage: "Our team is offline.",
  }) });
  const res = fakeResponse();
  await supportController.evaluateHandoff({ body: { phone: "923001234567", message: "agent", language: "en" }, restaurantId: "restaurant-1" }, res);
  assert.match(res.body.supportUnavailableMessage, /^Our team is offline\.\nTeam hours: .*\(Pakistan time\)\.$/);
  assert.notEqual(res.body.supportUnavailableMessage, DEFAULT_SETTINGS.supportUnavailableMessage);
});

test("when the AI cannot reply, a 'Bot could not reply' request is opened even outside support hours", async () => {
  SupportSettings.findOne = () => ({ lean: async () => ({ supportAvailabilityMode: "scheduled", supportWeeklySchedule: closedToday() }) });
  AgentRequest.findOne = () => ({ sort: async () => null });
  let saved = null;
  AgentRequest.create = async (doc) => { saved = { _id: "req-1", ...doc }; return saved; };
  const res = fakeResponse();
  await agentController.createFromWhatsApp({
    body: { phone: "923001234567", customerName: "Usman", message: "Hi", reason: "bot_error", keyword: "AI could not reply: 429 quota exceeded" },
    restaurantId: "restaurant-1",
    app: { get: () => null },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(saved.reason, "bot_error");
  assert.equal(saved.keyword, "AI could not reply: 429 quota exceeded");
  assert.equal(res.body.data.type, "error");

  // An ordinary bot hand-off outside support hours still opens nothing, as before.
  saved = null;
  const closed = fakeResponse();
  await agentController.createFromWhatsApp({ body: { phone: "923001234567", message: "Hi" }, restaurantId: "restaurant-1", app: { get: () => null } }, closed);
  assert.equal(saved, null);
  assert.equal(closed.body.unavailable, true);
});
