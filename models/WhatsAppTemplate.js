const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

// A message template approved (or not) by Meta, copied here so campaigns and reminders can choose one (step P7.6).
// Name, status and parameters come from Meta on every sync; purposes and the defaults are set by staff and kept.
const PURPOSES = ["broadcast", "reminder", "follow_up", "payment"];
const HEADER_TYPES = ["none", "text", "image", "video", "document"];
const STATUSES = ["approved", "pending", "rejected", "paused", "disabled"];

const templateSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  name: { type: String, required: true, trim: true },
  language: { type: String, required: true, trim: true }, // Meta language code, for example en or ur
  metaId: { type: String, default: "" },
  category: { type: String, enum: ["marketing", "utility", "authentication", ""], default: "" },
  headerType: { type: String, enum: HEADER_TYPES, default: "none" },
  bodyText: { type: String, default: "", maxlength: 2000 },
  bodyParamCount: { type: Number, default: 0 },
  // Which CRM value fills each {{n}} in the body: message, customer_name or category. Position 1 is message when unset.
  bodyParams: { type: [{ type: String, enum: ["message", "customer_name", "category"] }], default: [] },
  buttons: { type: [String], default: [] },
  status: { type: String, enum: STATUSES, default: "pending" },
  purposes: { type: [{ type: String, enum: PURPOSES }], default: [] },
  isDefault: { type: Boolean, default: false }, // the one used for its purposes, header type and language
  lastSyncedAt: { type: Date, default: null },
}, { timestamps: true });

templateSchema.index({ restaurantId: 1, name: 1, language: 1 }, { unique: true });

module.exports = mongoose.models.WhatsAppTemplate || mongoose.model("WhatsAppTemplate", templateSchema);
module.exports.PURPOSES = PURPOSES;
module.exports.HEADER_TYPES = HEADER_TYPES;
