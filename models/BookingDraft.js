const mongoose = require("mongoose");

// The booking a customer is building in WhatsApp (step P4.11). One draft per customer; the server holds the facts, not the AI.
const bookingDraftSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, trim: true },
  customerPhone: { type: String, required: true, trim: true },
  category: { type: String, default: "", trim: true },
  date: { type: String, default: "", trim: true },
  slot: { type: String, default: "", trim: true },
  adults: { type: Number, default: null },
  children: { type: [{ band: Number, count: Number, _id: false }], default: [] },
  childrenAnswered: { type: Boolean, default: false },
  guardianAccompanied: { type: Boolean, default: null },
  pendingCounts: { type: Object, default: null },
  // The offer the customer named, and why it could not be used (step P3.8).
  offerText: { type: String, default: "", trim: true, maxlength: 120 },
  offerId: { type: mongoose.Schema.Types.ObjectId, default: null },
  offerRefused: { type: String, default: "", trim: true, maxlength: 60 },
  status: { type: String, enum: ["collecting", "quoted", "confirmed"], default: "collecting" },
  quote: { type: Object, default: null },
  updatedAt: { type: Date, default: Date.now },
});

bookingDraftSchema.index({ restaurantId: 1, customerPhone: 1 }, { unique: true });
// An abandoned draft disappears after three days.
bookingDraftSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 });

module.exports = mongoose.model("BookingDraft", bookingDraftSchema);
