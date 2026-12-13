// Escalation (step P8.9): an event marked "WhatsApp" that nobody acknowledged within the set minutes is sent on
// WhatsApp to the next person: the first escalation level of the Support Workflow (for example the manager), else the
// human_request alert number, else WHATSAPP_CS_TEAM_NUMBER. Each notification is escalated once.
// Human-agent requests are left out here: the Support Workflow already escalates them level by level.
const DashboardNotification = require("../models/DashboardNotification");
const Setting = require("../models/Setting");
const logger = require("../utils/logger");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { roleDefaultsFrom, escalationMinutesFor, ROLES } = require("./notificationSettings");
const { getSupportSettings, getLegacyServerFallbackNumber } = require("./supportSettings");

const INTERVAL_MS = 60 * 1000;
const HANDLED_ELSEWHERE = new Set(["human_agent"]);
let lastRunAt = 0;

// The events the admin marked for WhatsApp escalation for any role.
const escalatingEvents = (roleDefaults) => Object.keys(roleDefaults[ROLES[0]])
  .filter((code) => !HANDLED_ELSEWHERE.has(code) && ROLES.some((role) => roleDefaults[role][code].whatsapp));

const recipientFor = (support) => {
  const level = (support.escalationLevels || [])[0];
  return { phone: level?.recipientPhone || support.whatsappAlertNumbers?.human_request || getLegacyServerFallbackNumber(), name: level?.name || "support team" };
};

async function runNotificationEscalation({ restaurantId = DEFAULT_RESTAURANT_ID, now = new Date(), send } = {}) {
  const setting = await Setting.findOne({ restaurantId }).select("notificationSettings").lean();
  const events = escalatingEvents(roleDefaultsFrom(setting?.notificationSettings?.roleDefaults));
  if (!events.length) return [];
  const minutes = await escalationMinutesFor(restaurantId);
  const due = await DashboardNotification.find({
    restaurantId, type: { $in: events }, acknowledgedAt: null, escalatedAt: null, createdAt: { $lte: new Date(now - minutes * 60 * 1000) },
  }).sort({ createdAt: 1 }).limit(20).lean();
  if (!due.length) return [];
  const recipient = recipientFor(await getSupportSettings(restaurantId));
  const sendText = send || require("./whatsappText").sendWhatsAppText;
  const escalated = [];
  for (const notification of due) {
    const claimed = await DashboardNotification.findOneAndUpdate({ _id: notification._id, escalatedAt: null, acknowledgedAt: null }, { $set: { escalatedAt: now } }, { returnDocument: "after" });
    if (!claimed) continue;
    escalated.push(String(notification._id));
    if (!recipient.phone) { logger.warn(`[Notifications] No number to escalate "${notification.title}" to.`); continue; }
    try {
      await sendText(recipient.phone, `Not acknowledged for ${minutes} minutes in the CRM: ${notification.title}. ${notification.message}`.slice(0, 1000));
    } catch (error) {
      logger.error(`[Notifications] Escalation of ${notification._id} to ${recipient.name} failed:`, error.message);
    }
  }
  return escalated;
}

// Called from the automation loop; does nothing until a minute has passed.
const runNotificationEscalationIfDue = async (now = new Date()) => {
  if (now.getTime() - lastRunAt < INTERVAL_MS) return null;
  lastRunAt = now.getTime();
  try { return await runNotificationEscalation({ now }); } catch (error) { logger.error("[Notifications] Escalation run failed:", error.message); return null; }
};

module.exports = { runNotificationEscalation, runNotificationEscalationIfDue, escalatingEvents };
