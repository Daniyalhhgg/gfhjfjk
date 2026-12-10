const mongoose = require("mongoose");

// One row per WhatsApp message the bot has started to handle, so a replayed webhook is not handled twice.
const processedMessageSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, trim: true },
  messageId: { type: String, required: true, trim: true },
  createdAt: { type: Date, default: Date.now },
});

processedMessageSchema.index({ restaurantId: 1, messageId: 1 }, { unique: true });
// Old rows are removed by the database itself after the retention period.
processedMessageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 14 * 24 * 60 * 60 });

module.exports = mongoose.model("ProcessedMessage", processedMessageSchema);
