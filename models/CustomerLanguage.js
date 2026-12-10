const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

// The language a customer is talking in (step P4.1). Kept per phone number so "ok", a date or a photo never flips it.
const SOURCES = ["detected", "customer_request", "staff", "default"];

const customerLanguageSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  phone: { type: String, required: true, trim: true },
  language: { type: String, enum: ["en", "roman", "ur"], required: true },
  languageSource: { type: String, enum: SOURCES, default: "detected" },
  languageUpdatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

customerLanguageSchema.index({ restaurantId: 1, phone: 1 }, { unique: true });

module.exports = mongoose.models.CustomerLanguage || mongoose.model("CustomerLanguage", customerLanguageSchema);
module.exports.SOURCES = SOURCES;
