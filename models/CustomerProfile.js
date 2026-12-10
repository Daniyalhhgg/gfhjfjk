const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { activityPlugin } = require("../services/activityLog");

// What the hotel knows about a customer beyond their chats and bookings (step P5.2).
// The customer's language is not here: CustomerLanguage is its single home.
const CONSENT_SOURCES = ["customer", "staff", "bot", "import"];

const customerProfileSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  phone: { type: String, required: true, trim: true },
  displayName: { type: String, default: "", trim: true, maxlength: 120 },
  preferences: {
    diet: { type: String, default: "", trim: true, maxlength: 120 },
    children: { type: String, default: "", trim: true, maxlength: 120 },
    favouriteService: { type: String, default: "", trim: true, maxlength: 120 },
    preferredHall: { type: String, default: "", trim: true, maxlength: 120 },
    other: { type: String, default: "", trim: true, maxlength: 300 },
  },
  tags: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
  doNotContact: { type: Boolean, default: false },
  marketingConsent: {
    value: { type: Boolean, default: false },
    at: { type: Date, default: null },
    source: { type: String, enum: [...CONSENT_SOURCES, ""], default: "" },
  },
}, { timestamps: true });

customerProfileSchema.index({ restaurantId: 1, phone: 1 }, { unique: true });
customerProfileSchema.plugin(activityPlugin, { entity: "customer_profile", customerPhone: "phone" });

module.exports = mongoose.models.CustomerProfile || mongoose.model("CustomerProfile", customerProfileSchema);
module.exports.CONSENT_SOURCES = CONSENT_SOURCES;
