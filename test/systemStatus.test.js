// P10.5: Settings > System status reads the health of the CRM and the bot, and changes nothing.
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Chat = require("../models/Chat");
const ErrorEvent = require("../models/ErrorEvent");
const { getSystemStatus } = require("../services/systemStatus");
const { can } = require("../config/permissions");

const now = new Date("2026-12-11T12:00:00Z");
const hoursAgo = (hours) => new Date(now - hours * 60 * 60 * 1000);
const realReadyState = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mongoose.connection), "readyState");
const setConnected = (value) => Object.defineProperty(mongoose.connection, "readyState", { get: () => value, configurable: true });

const useData = ({ inbound, bot, errors24 = 0, errorsBefore = 0, critical = 0 }) => {
  Chat.findOne = (filter) => ({ sort: () => ({ select: () => ({ lean: async () => {
    const at = filter.sender === "customer" ? inbound : bot;
    return at ? { createdAt: at } : null;
  } }) }) });
  ErrorEvent.countDocuments = async (filter) => (filter.severity ? critical : filter.createdAt.$lt ? errorsBefore : errors24);
};
const whatsapp = (overrides = {}) => ({ getAccessToken: () => "token", getPhoneNumberId: () => "123", getApiVersion: () => "v21.0", getPhoneNumberInfo: async () => ({ data: { display_phone_number: "+92 300 0000000", verified_name: "Hotel" } }), ...overrides });
const byKey = (status) => Object.fromEntries(status.checks.map((check) => [check.key, check]));

test.afterEach(() => {
  delete mongoose.connection.readyState;
  if (realReadyState) Object.defineProperty(Object.getPrototypeOf(mongoose.connection), "readyState", realReadyState);
});

test("a healthy system is ok, and the WhatsApp token is only tested with Meta when asked", async (t) => {
  const previous = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = "waba-1";
  t.after(() => { if (previous === undefined) delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID; else process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = previous; });
  setConnected(1);
  useData({ inbound: hoursAgo(1), bot: hoursAgo(1) });
  let metaCalls = 0;
  const wa = whatsapp({ getPhoneNumberInfo: async () => { metaCalls += 1; return { data: { display_phone_number: "+92 300 0000000" } }; } });
  const status = await getSystemStatus("h", { now, whatsapp: wa, queueCounts: async () => ({ waiting: 2, delayed: 1, failed: 0 }) });
  assert.equal(status.overall, "ok");
  assert.equal(byKey(status).whatsapp.state, "unknown");
  assert.equal(metaCalls, 0);
  const liveStatus = await getSystemStatus("h", { now, live: true, whatsapp: wa, queueCounts: async () => ({}) });
  assert.equal(byKey(liveStatus).whatsapp.state, "ok");
  assert.equal(metaCalls, 1);
  assert.match(byKey(status).queue.message, /3 reminders waiting/);
});

test("silence, a silent bot, an error jump and an expired token are reported", async () => {
  setConnected(1);
  useData({ inbound: hoursAgo(20), bot: hoursAgo(30), errors24: 12, errorsBefore: 3 });
  const expired = Object.assign(new Error("expired"), { response: { status: 401, data: { error: { code: 190, message: "Session has expired" } } } });
  const status = await getSystemStatus("h", { now, live: true, whatsapp: whatsapp({ getPhoneNumberInfo: async () => { throw expired; } }), queueCounts: () => new Promise(() => {}) });
  const checks = byKey(status);
  assert.equal(checks.inbound.state, "warning");
  assert.match(checks.inbound.message, /No customer message for 20 hours/);
  assert.equal(checks.bot.state, "warning");
  assert.equal(checks.errors.state, "warning");
  assert.equal(checks.whatsapp.state, "problem");
  assert.equal(checks.whatsapp.code, "WA_TOKEN_EXPIRED");
  assert.equal(checks.queue.state, "problem", "a queue that does not answer within 2 seconds is a problem");
  assert.equal(status.overall, "problem");
});

test("a lost database connection is a problem and nothing else is read", async () => {
  setConnected(0);
  Chat.findOne = () => { throw new Error("must not read"); };
  const status = await getSystemStatus("h", { now, whatsapp: whatsapp({ getAccessToken: () => "" }), queueCounts: async () => ({}) });
  const checks = byKey(status);
  assert.equal(checks.database.state, "problem");
  assert.equal(checks.inbound.state, "unknown");
  assert.equal(checks.whatsapp.state, "problem");
});

test("only admins can open System status", () => {
  assert.equal(can("admin", "system.view"), true);
  assert.equal(can("manager", "system.view"), false);
});
