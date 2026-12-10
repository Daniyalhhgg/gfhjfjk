const ProcessedMessage = require("../models/ProcessedMessage");

const DUPLICATE_KEY_ERROR = 11000;

// Claims a WhatsApp message id. The first caller gets duplicate:false, every later caller gets duplicate:true.
// A missing id cannot be tracked, so it is never reported as a duplicate (the message is handled normally).
const claimInboundMessage = async ({ restaurantId, messageId }) => {
  const id = String(messageId || "").trim();
  if (!id) return { duplicate: false, tracked: false };
  try {
    await ProcessedMessage.create({ restaurantId, messageId: id });
    return { duplicate: false, tracked: true };
  } catch (error) {
    if (error?.code === DUPLICATE_KEY_ERROR) return { duplicate: true, tracked: true };
    throw error;
  }
};

module.exports = { claimInboundMessage };
