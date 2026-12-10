const logger = require("../utils/logger");
const { claimInboundMessage } = require("../services/inboundDedupe");

// POST /api/chats/whatsapp/claim - the workflow calls this first for every customer message.
exports.claim = async (req, res) => {
  try {
    const result = await claimInboundMessage({ restaurantId: req.restaurantId, messageId: req.body?.messageId });
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.error("Inbound claim failed:", error.message);
    res.status(500).json({ success: false, message: "Could not check the message id." });
  }
};
