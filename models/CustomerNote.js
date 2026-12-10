const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { activityPlugin } = require("../services/activityLog");

// A short note about a customer. "staff" notes are only for the team; "bot" notes are also given to the AI in the customer brief.
const VISIBILITIES = ["staff", "bot"];

const customerNoteSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  phone: { type: String, required: true, trim: true },
  text: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
  visibility: { type: String, enum: VISIBILITIES, default: "staff" },
  author: {
    type: { type: String, enum: ["staff", "bot", "system"], default: "staff" },
    id: { type: String, default: "", trim: true, maxlength: 60 },
    name: { type: String, default: "", trim: true, maxlength: 160 },
  },
  at: { type: Date, default: Date.now },
}, { versionKey: false });

customerNoteSchema.index({ restaurantId: 1, phone: 1, at: -1 });
customerNoteSchema.plugin(activityPlugin, { entity: "customer_note", customerPhone: "phone" });

module.exports = mongoose.models.CustomerNote || mongoose.model("CustomerNote", customerNoteSchema);
module.exports.VISIBILITIES = VISIBILITIES;
