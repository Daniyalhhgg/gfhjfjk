const { recordStatuses } = require("../services/messageDelivery");
const MessageDelivery = require("../models/MessageDelivery");
const logger = require("../utils/logger");

// POST /api/whatsapp/delivery-status  - the workflow forwards WhatsApp's status webhook (step P7.9).
// A status that cannot be stored must never make the webhook fail, or WhatsApp keeps resending it.
exports.receiveStatuses = async (req, res) => {
  try {
    const statuses = Array.isArray(req.body?.statuses) ? req.body.statuses : [];
    const stored = await recordStatuses(req.restaurantId, statuses, { io: req.app.get("io") });
    res.json({ success: true, data: { received: statuses.length, stored: stored.length, statuses: stored } });
  } catch (error) {
    logger.error("Delivery status could not be recorded:", error.message);
    res.json({ success: true, data: { received: 0, stored: 0, statuses: [] } });
  }
};

// GET /api/whatsapp/deliveries?status=failed  - what staff see on the error log and the campaign result.
exports.listDeliveries = async (req, res) => {
  try {
    const query = { restaurantId: req.admin.restaurantId };
    if (req.query.status) query.status = String(req.query.status);
    if (req.query.phone) query.phone = String(req.query.phone).replace(/\D/g, "");
    if (req.query.campaignId) query.campaignId = req.query.campaignId;
    const rows = await MessageDelivery.find(query).sort({ statusAt: -1 }).limit(Math.min(200, Number(req.query.limit) || 50)).lean();
    res.json({ success: true, data: rows });
  } catch (error) {
    logger.error("listDeliveries error:", error.message);
    res.status(500).json({ success: false, message: "Could not load the delivery statuses." });
  }
};
