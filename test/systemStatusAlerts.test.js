// P10.5: a failing System status check becomes one dashboard notification per check per day.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const DashboardNotification = require("../models/DashboardNotification");
const { runSystemStatusAlerts } = require("../services/systemStatusAlerts");

test("problems and warnings are announced once a day; ok and not-checked are not", async (t) => {
  const created = [];
  const originalFind = DashboardNotification.findOne;
  const originalCreate = DashboardNotification.create;
  DashboardNotification.findOne = async (filter) => created.find((item) => item.sourceKey === filter.sourceKey) || null;
  DashboardNotification.create = async (data) => { created.push(data); return { toObject: () => data }; };
  t.after(() => { DashboardNotification.findOne = originalFind; DashboardNotification.create = originalCreate; });

  const status = { overall: "problem", checks: [
    { key: "database", label: "Database", state: "ok", message: "Connected." },
    { key: "whatsapp", label: "WhatsApp", state: "problem", message: "The WhatsApp access token has expired or was revoked." },
    { key: "inbound", label: "Customer messages", state: "warning", message: "No customer message for 20 hours." },
    { key: "templates", label: "WhatsApp templates", state: "unknown", message: "Not checked." },
  ] };
  const now = new Date("2026-12-11T12:00:00Z");
  const emitted = [];
  const io = { to: () => ({ emit: (event, data) => emitted.push(data) }) };
  assert.deepEqual(await runSystemStatusAlerts({ io, restaurantId: "h", now, status }), ["whatsapp", "inbound"]);
  await runSystemStatusAlerts({ io, restaurantId: "h", now: new Date("2026-12-11T18:00:00Z"), status });
  assert.equal(created.length, 2, "the same day gives no second notification");
  assert.equal(created[0].type, "system_problem");
  assert.match(created[0].title, /Problem: WhatsApp/);
  assert.match(created[0].message, /Settings > System Status/);
  assert.equal(emitted.length, 2, "the dashboard is told live");
  await runSystemStatusAlerts({ io, restaurantId: "h", now: new Date("2026-12-12T09:00:00Z"), status });
  assert.equal(created.length, 4, "a new day reminds again");
});

test("the automation loop runs the offer lifecycle and the status alerts", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "services", "supportAutomationService.js"), "utf8");
  assert.match(source, /await runOfferLifecycleIfDue\(io\);/);
  assert.match(source, /await runSystemStatusAlertsIfDue\(io\);/);
});
