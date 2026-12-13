const mongoose = require("mongoose");
const { EVENT_CODES } = require("../config/notificationEvents");

const dashboardNotificationSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, trim: true, index: true },
  sourceKey: { type: String, required: true, trim: true, maxlength: 200 },
  type: {
    type: String,
    required: true,
    // The event catalogue (step P8.9): config/notificationEvents.js.
    enum: EVENT_CODES,
  },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  entityType: { type: String, default: "", trim: true, maxlength: 40 },
  entityId: { type: String, default: "", trim: true, maxlength: 100 },
  readAt: { type: Date, default: null, index: true },
  // Acknowledged: someone has taken care of it; a repeating sound stops and no escalation follows (step P8.9).
  acknowledgedAt: { type: Date, default: null, index: true },
  acknowledgedBy: { id: { type: String, default: "" }, name: { type: String, default: "" } },
  escalatedAt: { type: Date, default: null },
}, { timestamps: true });

dashboardNotificationSchema.index({ restaurantId: 1, sourceKey: 1 }, { unique: true });
dashboardNotificationSchema.index({ restaurantId: 1, createdAt: -1 });

module.exports = mongoose.model("DashboardNotification", dashboardNotificationSchema);
