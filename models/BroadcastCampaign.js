const mongoose = require("mongoose");

// One send of a broadcast to a list of customers (step P7.2). It runs on the server, so closing the browser does not stop it.
// Progress and results are saved as it goes; every customer has a BroadcastRecipient row with the result per part.
const PART_TYPES = ["text", "image", "video", "audio", "document"];

const partCountSchema = new mongoose.Schema({
  sent: { type: Number, default: 0 },
  fellBack: { type: Number, default: 0 }, // media sent as the text template instead
  failed: { type: Number, default: 0 },
  skipped: { type: Number, default: 0 },
}, { _id: false });

const campaignSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  source: { type: String, enum: ["manual", "schedule", "resend"], default: "manual" },
  scheduleId: { type: mongoose.Schema.Types.ObjectId, ref: "BroadcastSchedule", default: null, index: true },
  resendOf: { type: mongoose.Schema.Types.ObjectId, ref: "BroadcastCampaign", default: null },
  category: { type: String, required: true },
  item: { type: String, default: "" },
  message: { type: String, default: "", maxlength: 1024 },
  media: {
    imageUrl: { type: String, default: "" },
    videoUrl: { type: String, default: "" },
    audioUrl: { type: String, default: "" },
    documentUrl: { type: String, default: "" },
  },
  status: { type: String, enum: ["queued", "running", "completed", "failed", "cancelled"], default: "queued", index: true },
  counts: {
    total: { type: Number, default: 0 },
    pending: { type: Number, default: 0 },
    sent: { type: Number, default: 0 }, // every part delivered
    partial: { type: Number, default: 0 }, // something reached the customer, something did not
    failed: { type: Number, default: 0 }, // nothing reached the customer
    skipped: { type: Number, default: 0 }, // do-not-contact and similar
  },
  parts: {
    type: Object.fromEntries(PART_TYPES.map((type) => [type, { type: partCountSchema, default: () => ({}) }])),
    default: () => ({}),
  },
  errorsByCode: { type: Map, of: Number, default: () => ({}) },
  warnings: { type: [{ code: String, text: String, phones: [String] }], default: [] }, // pre-flight findings
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  lockExpiresAt: { type: Date, default: null },
  lastError: { type: String, default: "", maxlength: 500 },
}, { timestamps: true });

campaignSchema.index({ restaurantId: 1, createdAt: -1 });
campaignSchema.index({ status: 1, lockExpiresAt: 1 });

module.exports = mongoose.models.BroadcastCampaign || mongoose.model("BroadcastCampaign", campaignSchema);
module.exports.PART_TYPES = PART_TYPES;
