// Settings > System status (step P10.5): is everything the CRM and the WhatsApp bot depend on working right now?
// Each check answers ok, warning, problem or unknown with one sentence staff can act on. Reading the status changes
// nothing. The WhatsApp token is checked with Meta only when asked (live), because that is a call to Meta.
const mongoose = require("mongoose");
const Chat = require("../models/Chat");
const ErrorEvent = require("../models/ErrorEvent");
const waClient = require("./whatsappClient");
const { classify } = require("./whatsappErrors");

const HOUR = 60 * 60 * 1000;
const QUEUE_TIMEOUT_MS = 2000;

// Defaults; a hotel with long quiet nights can raise them through the environment.
const quietHoursLimit = () => Number(process.env.SYSTEM_STATUS_QUIET_HOURS) || 12;
const errorJumpFactor = 2;
const errorJumpMinimum = 5;

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms)),
]);

// The reminder queue (Bull on Redis). Required only here, so reading the status never starts a queue in tests.
const reminderQueueCounts = async () => {
  const { reminderQueue } = require("./reminderQueue");
  return reminderQueue.getJobCounts();
};

const hoursSince = (date, now) => (date ? (now - new Date(date)) / HOUR : null);
const latest = (filter) => Chat.findOne(filter).sort({ createdAt: -1 }).select("createdAt").lean();

async function getSystemStatus(restaurantId, { live = false, now = new Date(), queueCounts = reminderQueueCounts, whatsapp = waClient } = {}) {
  const checks = [];
  const add = (key, label, state, message, detail = {}) => checks.push({ key, label, state, message, ...detail });

  const dbState = mongoose.connection.readyState;
  add("database", "Database", dbState === 1 ? "ok" : "problem", dbState === 1 ? "Connected." : "The database is not connected. Customers get no answers until it is back.");

  const since24 = new Date(now - 24 * HOUR);
  const since48 = new Date(now - 48 * HOUR);
  const [lastInbound, lastBotReply, errors24, errorsBefore, critical24] = dbState === 1 ? await Promise.all([
    latest({ restaurantId, sender: "customer" }),
    latest({ restaurantId, sender: "bot" }),
    ErrorEvent.countDocuments({ restaurantId, createdAt: { $gte: since24 } }),
    ErrorEvent.countDocuments({ restaurantId, createdAt: { $gte: since48, $lt: since24 } }),
    ErrorEvent.countDocuments({ restaurantId, createdAt: { $gte: since24 }, severity: "critical" }),
  ]) : [null, null, null, null, null];

  const inboundHours = hoursSince(lastInbound?.createdAt, now);
  if (dbState !== 1) add("inbound", "Customer messages", "unknown", "Not known while the database is not connected.");
  else if (inboundHours === null) add("inbound", "Customer messages", "warning", "No customer message has ever reached the CRM.");
  else add("inbound", "Customer messages", inboundHours > quietHoursLimit() ? "warning" : "ok",
    inboundHours > quietHoursLimit()
      ? `No customer message for ${Math.floor(inboundHours)} hours. Check that the WhatsApp webhook and the n8n workflow are running.`
      : "Customer messages are arriving.", { at: lastInbound.createdAt });

  const botHours = hoursSince(lastBotReply?.createdAt, now);
  if (dbState !== 1) add("bot", "Bot replies (n8n)", "unknown", "Not known while the database is not connected.");
  else if (botHours === null) add("bot", "Bot replies (n8n)", "warning", "The bot has never saved a reply in the CRM.");
  else {
    const silent = inboundHours !== null && lastInbound && new Date(lastInbound.createdAt) - new Date(lastBotReply.createdAt) > HOUR;
    add("bot", "Bot replies (n8n)", silent ? "warning" : "ok",
      silent ? "Customers wrote after the bot's last reply more than an hour ago. Check that the n8n workflow is active." : "The bot is replying.",
      { at: lastBotReply.createdAt });
  }

  if (dbState === 1) {
    const jumped = errors24 >= errorJumpMinimum && errors24 >= errorJumpFactor * Math.max(errorsBefore, 1);
    const state = critical24 > 0 ? "problem" : jumped ? "warning" : "ok";
    const message = critical24 > 0 ? `${critical24} critical errors in the last 24 hours. Open Error Log.`
      : jumped ? `${errors24} errors in the last 24 hours, against ${errorsBefore} the day before. Open Error Log.`
        : `${errors24} errors in the last 24 hours.`;
    add("errors", "Errors", state, message, { last24Hours: errors24, previous24Hours: errorsBefore, critical24Hours: critical24 });
  } else {
    add("errors", "Errors", "unknown", "Not known while the database is not connected.");
  }

  const configured = Boolean(whatsapp.getAccessToken() && whatsapp.getPhoneNumberId());
  if (!configured) {
    add("whatsapp", "WhatsApp", "problem", "WhatsApp Cloud API credentials are not set on the server.");
  } else if (!live) {
    add("whatsapp", "WhatsApp", "unknown", "Settings are present. Press Check WhatsApp to test the token with Meta.", { apiVersion: whatsapp.getApiVersion() });
  } else {
    try {
      const response = await whatsapp.getPhoneNumberInfo();
      const info = response.data || {};
      add("whatsapp", "WhatsApp", "ok", `Token works for ${info.display_phone_number || "the hotel number"}${info.verified_name ? ` (${info.verified_name})` : ""}.`,
        { apiVersion: whatsapp.getApiVersion(), qualityRating: info.quality_rating || "" });
    } catch (error) {
      const found = classify(error);
      add("whatsapp", "WhatsApp", "problem", found.code === "WA_TOKEN_EXPIRED"
        ? "The WhatsApp access token has expired or was revoked. An admin must renew it."
        : "Meta did not accept the WhatsApp settings. See Error Log for the reason.", { code: found.code });
    }
  }
  add("templates", "WhatsApp templates", process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ? "ok" : "warning",
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ? "Template sync is set up." : "WHATSAPP_BUSINESS_ACCOUNT_ID is not set, so templates cannot be read from Meta.");

  try {
    const counts = await withTimeout(queueCounts(), QUEUE_TIMEOUT_MS);
    const failed = Number(counts.failed || 0);
    add("queue", "Reminder queue", failed > 0 ? "warning" : "ok",
      failed > 0 ? `${failed} reminders failed in the queue.` : `${Number(counts.waiting || 0) + Number(counts.delayed || 0)} reminders waiting.`, { counts });
  } catch {
    add("queue", "Reminder queue", "problem", "The reminder queue (Redis) cannot be reached, so scheduled reminders are not sent.");
  }

  // A check that is not known yet (WhatsApp before Check WhatsApp) does not make the whole status look bad.
  const order = { problem: 0, warning: 1, unknown: 2, ok: 2 };
  const overall = checks.reduce((worst, check) => (order[check.state] < order[worst] ? check.state : worst), "ok");
  return { overall, checkedAt: now, checks };
}

module.exports = { getSystemStatus };
