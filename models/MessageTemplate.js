const mongoose = require("mongoose");
const { activityPlugin } = require("../services/activityLog");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

// Every customer-facing sentence the system sends, in three languages (step P4.2). Duties name who "speaks" the message (P4.10).
const DUTIES = ["conversation", "booking", "payment", "follow_up", "events", "broadcast", "handoff", "reporting"];

const textsSchema = new mongoose.Schema({
  en: { type: String, default: "", maxlength: 2000 },
  roman: { type: String, default: "", maxlength: 2000 },
  ur: { type: String, default: "", maxlength: 2000 },
}, { _id: false });

const messageTemplateSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID, index: true },
  key: { type: String, required: true, trim: true, maxlength: 80 },
  channel: { type: String, enum: ["whatsapp", "crm", "staff"], default: "whatsapp" },
  duty: { type: String, enum: DUTIES, default: "conversation" },
  description: { type: String, default: "", trim: true, maxlength: 240 },
  texts: { type: textsSchema, default: () => ({}) },
  placeholders: { type: [String], default: [] },
  active: { type: Boolean, default: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });

messageTemplateSchema.index({ restaurantId: 1, key: 1 }, { unique: true });

messageTemplateSchema.plugin(activityPlugin, { entity: "message_template" });

module.exports = mongoose.models.MessageTemplate || mongoose.model("MessageTemplate", messageTemplateSchema);
module.exports.DUTIES = DUTIES;
