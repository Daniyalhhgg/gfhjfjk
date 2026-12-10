const mongoose = require("mongoose");

// One customer in one campaign, with the result of each part (text, picture, video, voice note, document) (steps P7.2 and P7.7).
const partSchema = new mongoose.Schema({
  type: { type: String, enum: ["text", "image", "video", "audio", "document"], required: true },
  via: { type: String, enum: ["free", "template", "text_template"], default: "free" },
  status: { type: String, enum: ["pending", "sent", "failed", "skipped", "fell_back"], default: "pending" },
  errorCode: { type: String, default: "" },
  detail: { type: String, default: "", maxlength: 500 },
  attempts: { type: Number, default: 0 },
  messageId: { type: String, default: "" },
  sentAt: { type: Date, default: null },
}, { _id: false });

const recipientSchema = new mongoose.Schema({
  campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "BroadcastCampaign", required: true },
  restaurantId: { type: String, required: true },
  phone: { type: String, required: true },
  name: { type: String, default: "" },
  inWindow: { type: Boolean, default: false },
  status: { type: String, enum: ["pending", "sent", "partial", "failed", "skipped"], default: "pending" },
  skipReason: { type: String, default: "" },
  parts: { type: [partSchema], default: [] },
  processedAt: { type: Date, default: null },
}, { timestamps: true });

recipientSchema.index({ campaignId: 1, status: 1 });
recipientSchema.index({ campaignId: 1, phone: 1 }, { unique: true });

module.exports = mongoose.models.BroadcastRecipient || mongoose.model("BroadcastRecipient", recipientSchema);
