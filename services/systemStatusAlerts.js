// Tells the admins on the dashboard when a System status check fails (step P10.5), so a stopped bot, an expired
// WhatsApp token or a lost Redis is noticed without anyone opening the page. One notification per check per day.
const logger = require("../utils/logger");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { getSystemStatus } = require("./systemStatus");

const INTERVAL_MS = 15 * 60 * 1000;
let lastRunAt = 0;

const notify = async (io, data) => {
  const { publishDashboardNotification } = require("./dashboardNotificationService");
  await publishDashboardNotification({ app: { get: () => io } }, data);
};

// The WhatsApp token is tested with Meta here too (live), at most once every 15 minutes.
async function runSystemStatusAlerts({ io, restaurantId = DEFAULT_RESTAURANT_ID, now = new Date(), status } = {}) {
  const result = status || await getSystemStatus(restaurantId, { live: true, now });
  const day = now.toISOString().slice(0, 10);
  const failing = result.checks.filter((check) => check.state === "problem" || check.state === "warning");
  for (const check of failing) {
    await notify(io, {
      restaurantId,
      sourceKey: `system_status:${check.key}:${check.state}:${day}`,
      type: "system_problem",
      title: `${check.state === "problem" ? "Problem" : "Check"}: ${check.label}`,
      message: `${check.message} Open Settings > System Status.`,
      entityType: "system",
    });
  }
  return failing.map((check) => check.key);
}

// Called from the automation loop; does nothing until the interval has passed.
const runSystemStatusAlertsIfDue = async (io, now = new Date()) => {
  if (now.getTime() - lastRunAt < INTERVAL_MS) return null;
  lastRunAt = now.getTime();
  try { return await runSystemStatusAlerts({ io, now }); } catch (error) { logger.error("[System status] Alert run failed:", error.message); return null; }
};

module.exports = { runSystemStatusAlerts, runSystemStatusAlertsIfDue };
