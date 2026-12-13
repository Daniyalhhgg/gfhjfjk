const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

// What WhatsApp says happened to one message we sent (step P7.9).
// Meta accepting a message is not delivery: the status webhook is the only place that says sent, delivered, read or failed.
const STATUSES = ["accepted", "sent", "delivered", "read", "failed"];

const messageDeliverySchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  messageId: { type: String, required: true, trim: true },
  phone: { type: String, default: "", trim: true },
  status: { type: String, enum: STATUSES, default: "accepted" },
  errorCode: { type: String, default: "", trim: true, maxlength: 60 },
  metaCode: { type: Number, default: null },
  detail: { type: String, default: "", maxlength: 500 },
  // Where the message came from, so staff can find it again.
  source: { type: String, enum: ["broadcast", "chat", "bot", "reminder", "unknown"], default: "unknown" },
  campaignId: { type: mongoose.Schema.Types.ObjectId, default: null },
  statusAt: { type: Date, default: Date.now },
  deliveredAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
  failedAt: { type: Date, default: null },
}, { timestamps: true });

messageDeliverySchema.index({ restaurantId: 1, messageId: 1 }, { unique: true });
messageDeliverySchema.index({ restaurantId: 1, status: 1, statusAt: -1 });

module.exports = mongoose.models.MessageDelivery || mongoose.model("MessageDelivery", messageDeliverySchema);
module.exports.STATUSES = STATUSES;
