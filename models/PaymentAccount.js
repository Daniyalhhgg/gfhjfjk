const mongoose = require('mongoose');
const { activityPlugin } = require("../services/activityLog");

// A bank or wallet account the hotel gives to customers for advance payments (step P2.4).
const paymentAccountSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, trim: true, index: true },
  type: { type: String, enum: ['bank', 'jazzcash', 'easypaisa', 'raast'], default: 'bank' },
  bankName: { type: String, default: '', trim: true, maxlength: 80 },
  accountTitle: { type: String, required: true, trim: true, maxlength: 120 },
  accountNumber: { type: String, default: '', trim: true, maxlength: 40 },
  iban: { type: String, default: '', trim: true, uppercase: true, maxlength: 40 },
  instructions: { type: String, default: '', trim: true, maxlength: 500 },
  // Empty list means the account is offered for every service.
  services: { type: [String], default: [] },
  isDefault: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  changedAt: { type: Date, default: Date.now },
  changedBy: { type: String, default: '', trim: true, maxlength: 160 },
}, { timestamps: true });

paymentAccountSchema.index({ restaurantId: 1, active: 1 });

paymentAccountSchema.plugin(activityPlugin, { entity: "payment_account" });

module.exports = mongoose.model('PaymentAccount', paymentAccountSchema);
