const mongoose = require("mongoose");
const { activityPlugin } = require("../services/activityLog");

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = ["slot", "room", "event", "walkin"];
// Which menu editor a service uses. "standard" fits any new service; the others are the specialised editors.
const TEMPLATES = ["standard", "buffet", "wedding", "corporate", "rooms", "restaurant", "movie"];

const timeSlotSchema = new mongoose.Schema({
  label: { type: String, default: "", trim: true, maxlength: 40 },
  startTime: { type: String, required: true, match: TIME_RE },
  endTime: { type: String, required: true, match: TIME_RE },
  capacity: { type: Number, min: 0, max: 100000, default: 0 },
}, { _id: false });

const aliasSchema = new mongoose.Schema({
  en: { type: [String], default: [] },
  roman: { type: [String], default: [] },
  ur: { type: [String], default: [] },
}, { _id: false });

// A service the hotel sells (Hi-Tea, Dinner, Rooms ...). Staff add and change these in the CRM.
const categorySchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  icon: { type: String, default: "", trim: true, maxlength: 16 },
  color: { type: String, default: "", trim: true, maxlength: 20 },
  template: { type: String, enum: TEMPLATES, default: "standard" },
  shortName: { type: String, default: "", trim: true, maxlength: 40 },
  menuLabel: { type: String, default: "", trim: true, maxlength: 80 },
  menuTheme: { type: mongoose.Schema.Types.Mixed, default: null },
  slotKey: { type: String, default: "", trim: true, maxlength: 120 },
  kind: { type: String, enum: KINDS, default: "slot" },
  timeSlots: { type: [timeSlotSchema], default: [] },
  minGuests: { type: Number, min: 1, default: null },
  maxGuests: { type: Number, min: 1, default: null },
  advancePercent: { type: Number, min: 0, max: 100, default: null },
  aliases: { type: aliasSchema, default: () => ({}) },
  // Words customers use in messages about this service, in three languages. Used to sort inquiries by service.
  keywords: { type: aliasSchema, default: () => ({}) },
  mediaEnabled: { type: Boolean, default: true },
  active: { type: Boolean, default: true, index: true },
  sortOrder: { type: Number, default: 0 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });

categorySchema.index({ restaurantId: 1, name: 1 }, { unique: true });

categorySchema.plugin(activityPlugin, { entity: "category" });

module.exports = mongoose.model("Category", categorySchema);
module.exports.KINDS = KINDS;
module.exports.TEMPLATES = TEMPLATES;
