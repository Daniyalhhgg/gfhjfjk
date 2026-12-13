const MessageDelivery = require("../models/MessageDelivery");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const { classify } = require("./whatsappErrors");
const errorEvents = require("./errorEvents");
const logger = require("../utils/logger");

// WhatsApp tells us later what happened to each message (step P7.9). Meta accepting a message only means it was queued,
// so until a status arrives nothing can be called delivered. A status never goes backwards: read stays read.
const ORDER = Object.freeze({ accepted: 0, sent: 1, delivered: 2, read: 3, failed: 4 });
const { digitsOnly } = require("../utils/phone");

// Meta sends one entry per message, with its own timestamp in seconds.
const readStatus = (row) => {
  const status = String(row && row.status ? row.status : "").toLowerCase();
  if (!ORDER[status] && status !== "accepted") return null;
  const seconds = Number(row.timestamp);
  const error = Array.isArray(row.errors) && row.errors.length ? row.errors[0] : null;
  const classified = error ? classify({ response: { data: { error: { code: error.code, message: error.title || error.message || "", error_data: error.error_data } } } }) : null;
  return {
    messageId: String(row.id || "").trim(),
    phone: digitsOnly(row.recipient_id),
    status,
    statusAt: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date(),
    errorCode: classified ? classified.code : "",
    metaCode: error && error.code !== undefined ? Number(error.code) : null,
    detail: classified ? classified.detail : "",
  };
};

const timeField = (status) => (status === "delivered" ? "deliveredAt" : status === "read" ? "readAt" : status === "failed" ? "failedAt" : null);

// Writes one status. Returns what was stored, or null when the entry is not a status we understand.
const recordStatus = async (restaurantId, row, { io = null } = {}) => {
  const update = readStatus(row);
  if (!update || !update.messageId) return null;
  const existing = await MessageDelivery.findOne({ restaurantId, messageId: update.messageId }).lean();
  // A late "sent" after "delivered" must not undo the delivery.
  const keepOld = existing && ORDER[existing.status] > ORDER[update.status] && update.status !== "failed";
  const set = {
    phone: update.phone || (existing && existing.phone) || "",
    statusAt: update.statusAt,
    ...(keepOld ? {} : { status: update.status }),
    ...(update.errorCode ? { errorCode: update.errorCode, metaCode: update.metaCode, detail: update.detail } : {}),
  };
  const field = timeField(update.status);
  if (field && !(existing && existing[field])) set[field] = update.statusAt;
  // The message was sent by one of our own flows; link it to the campaign when we know it.
  const part = await BroadcastRecipient.findOne({ restaurantId, "parts.messageId": update.messageId }).select("campaignId phone").lean();
  if (part) { set.source = "broadcast"; set.campaignId = part.campaignId; if (!set.phone) set.phone = part.phone; }
  const saved = await MessageDelivery.findOneAndUpdate(
    { restaurantId, messageId: update.messageId },
    { $set: set, $setOnInsert: { restaurantId, messageId: update.messageId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();

  if (update.status === "failed") {
    // The message was accepted by WhatsApp earlier and still did not reach the customer: staff must see that.
    errorEvents.recordError({
      code: update.errorCode || "WA_UNDELIVERABLE",
      restaurantId,
      customerPhone: saved.phone,
      source: part ? "broadcast" : "whatsapp",
      detail: `WhatsApp could not deliver the message${update.detail ? `: ${update.detail}` : "."}`,
      context: { messageId: update.messageId, metaCode: update.metaCode, campaignId: part ? String(part.campaignId) : null },
    });
    if (part) {
      await BroadcastRecipient.updateOne(
        { restaurantId, "parts.messageId": update.messageId },
        { $set: { "parts.$.status": "failed", "parts.$.errorCode": update.errorCode || "WA_UNDELIVERABLE", "parts.$.detail": String(update.detail).slice(0, 500) } },
      );
    }
  }
  if (io) io.to("chat-admins").emit("message_delivery", { messageId: saved.messageId, phone: saved.phone, status: saved.status, errorCode: saved.errorCode });
  return saved;
};

// One webhook can carry several statuses.
const recordStatuses = async (restaurantId, statuses, { io = null } = {}) => {
  const rows = Array.isArray(statuses) ? statuses : [];
  const results = [];
  for (const row of rows) {
    try {
      const saved = await recordStatus(restaurantId, row, { io });
      if (saved) results.push({ messageId: saved.messageId, status: saved.status, errorCode: saved.errorCode });
    } catch (error) {
      logger.warn("A WhatsApp delivery status could not be stored:", error.message);
    }
  }
  return results;
};

module.exports = { recordStatuses, recordStatus, readStatus };
