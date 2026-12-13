// P8.9: notification events, settings per role and per person, acknowledgement and escalation.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Setting = require("../models/Setting");
const Admin = require("../models/Admin");
const DashboardNotification = require("../models/DashboardNotification");
const SupportSettings = require("../models/SupportSettings");
const { EVENT_CODES, eventOf } = require("../config/notificationEvents");
const { readSettings, saveRoleDefaults, saveMine, effectiveFor, roleDefaultsFrom } = require("../services/notificationSettings");
const { runNotificationEscalation } = require("../services/notificationEscalation");

const store = { setting: null, prefs: null };
test.beforeEach(() => {
  store.setting = null; store.prefs = null;
  Setting.findOne = () => ({ select: () => ({ lean: async () => store.setting }), lean: async () => store.setting });
  Setting.updateOne = async (filter, update) => {
    store.setting = store.setting || {};
    store.setting.notificationSettings = { roleDefaults: update.$set["notificationSettings.roleDefaults"], escalationMinutes: update.$set["notificationSettings.escalationMinutes"] };
  };
  Admin.findById = () => ({ select: () => ({ lean: async () => ({ notificationPrefs: store.prefs }) }) });
  Admin.updateOne = async (filter, update) => { store.prefs = update.$set.notificationPrefs; };
});

const admin = { _id: "a1", role: "admin", restaurantId: "h" };
const manager = { _id: "m1", role: "manager", restaurantId: "h" };

test("every notification type the code sends is in the event catalogue", () => {
  const files = ["controllers", "services"].flatMap((dir) => fs.readdirSync(path.join(__dirname, "..", dir)).filter((f) => f.endsWith(".js")).map((f) => path.join(__dirname, "..", dir, f)));
  const used = new Set();
  // The object given to a call that creates a notification: publishDashboardNotification(req, { ... type: "x" ... }),
  // notify(io, { ... }) in the scheduled jobs, or DashboardNotification.create({ ... }).
  const call = /(publishDashboardNotification\([^,]+,\s*\{|notify\(io, \{|DashboardNotification\.create\(\{)([\s\S]{0,600}?)\}\)/g;
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(call)) {
      const type = /\btype: "([a-z_]+)"/.exec(match[2]);
      if (type) used.add(type[1]);
    }
  }
  assert.ok(used.size >= 8, `found ${used.size} notification types`);
  for (const type of used) assert.ok(EVENT_CODES.includes(type), `${type} is sent but not in config/notificationEvents.js`);
});

test("a critical event can never be muted, by the admin or by a person", async () => {
  await saveRoleDefaults(admin, { roleDefaults: { manager: { system_problem: { enabled: false, sound: false, volume: 0 } } } });
  const saved = await saveMine(manager, { events: { system_problem: { enabled: false, sound: false } } });
  const effective = saved.effective.events.system_problem;
  assert.equal(effective.enabled, true);
  assert.equal(effective.sound, true);
  assert.ok(effective.volume >= 30);
});

test("an event the admin switched off for a role stays off; a person can change sound and volume", async () => {
  await saveRoleDefaults(admin, { roleDefaults: { manager: { booking_changed: { enabled: false } } }, escalationMinutes: 15 });
  const result = await saveMine(manager, { events: { booking_changed: { enabled: true }, new_booking: { soundName: "bell", volume: 35 } }, doNotDisturb: true, quietHours: { enabled: true, start: "23:00", end: "07:00" } });
  assert.equal(result.effective.events.booking_changed.enabled, false);
  assert.equal(result.effective.events.new_booking.soundName, "bell");
  assert.equal(result.effective.events.new_booking.volume, 35);
  assert.equal(result.effective.doNotDisturb, true);
  assert.equal(result.effective.quietHours.start, "23:00");
  assert.equal(result.escalationMinutes, 15);
  assert.deepEqual(Object.keys(result.roleDefaults), ["manager"], "a manager sees only their own role's defaults");
});

test("muting an event for one person does not mute it for another", async () => {
  const defaults = roleDefaultsFrom({});
  const mine = effectiveFor(defaults.manager, { events: { new_booking: { sound: false } } });
  const theirs = effectiveFor(defaults.manager, {});
  assert.equal(mine.new_booking.sound, false);
  assert.equal(theirs.new_booking.sound, true);
  assert.equal(effectiveFor(defaults.manager, {}).customer_message.sound, false, "a normal customer message plays nothing");
});

test("bad values are cleaned: unknown sound, volume out of range, unknown event refused", async () => {
  await saveRoleDefaults(admin, { roleDefaults: { admin: { new_booking: { soundName: "siren", volume: 500, repeatSeconds: -3 } } } });
  const { roleDefaults } = await readSettings(admin);
  assert.equal(roleDefaults.admin.new_booking.soundName, eventOf("new_booking").defaults.soundName);
  assert.equal(roleDefaults.admin.new_booking.volume, 100);
  assert.equal(roleDefaults.admin.new_booking.repeatSeconds, 0);
  await assert.rejects(saveMine(manager, { events: { nonsense: {} } }), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(saveRoleDefaults(admin, { roleDefaults: { owner: {} } }), (error) => error.code === "VALIDATION_FAILED");
});

test("an unacknowledged critical event is escalated on WhatsApp once; human requests are left to the support workflow", async (t) => {
  const now = new Date("2026-12-11T12:00:00Z");
  const notes = [
    { _id: "n1", type: "system_problem", title: "Problem: WhatsApp", message: "Token expired.", createdAt: new Date(now - 30 * 60000) },
  ];
  let findFilter;
  const originals = { find: DashboardNotification.find, claim: DashboardNotification.findOneAndUpdate, support: SupportSettings.findOne };
  DashboardNotification.find = (filter) => { findFilter = filter; return { sort: () => ({ limit: () => ({ lean: async () => notes.filter((n) => !n.escalatedAt) }) }) }; };
  DashboardNotification.findOneAndUpdate = async (filter, update) => { const n = notes.find((x) => x._id === filter._id && !x.escalatedAt); if (!n) return null; n.escalatedAt = update.$set.escalatedAt; return n; };
  SupportSettings.findOne = () => ({ lean: async () => ({ escalationLevels: [{ name: "Manager", recipientPhone: "+923001112223", delayMinutes: 5 }] }) });
  t.after(() => { DashboardNotification.find = originals.find; DashboardNotification.findOneAndUpdate = originals.claim; SupportSettings.findOne = originals.support; });
  const sent = [];
  const send = async (phone, text) => { sent.push({ phone, text }); };
  assert.deepEqual(await runNotificationEscalation({ restaurantId: "h", now, send }), ["n1"]);
  assert.equal(sent[0].phone, "+923001112223");
  assert.match(sent[0].text, /Not acknowledged for 10 minutes in the CRM: Problem: WhatsApp/);
  assert.equal(findFilter.type.$in.includes("human_agent"), false);
  assert.ok(findFilter.type.$in.includes("system_problem"));
  assert.deepEqual(await runNotificationEscalation({ restaurantId: "h", now, send }), [], "never twice");
  assert.equal(sent.length, 1);
});

test("the acknowledge route and the settings routes exist", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  assert.match(read("routes/dashboardNotificationRoutes.js"), /router\.patch\("\/:id\/acknowledge", auth, controller\.acknowledgeNotification\)/);
  assert.match(read("routes/notificationSettingsRoutes.js"), /requirePermission\("notifications\.manage"\)/);
  assert.match(read("services/supportAutomationService.js"), /await runNotificationEscalationIfDue\(\);/);
});
