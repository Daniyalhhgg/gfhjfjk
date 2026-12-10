const mongoose = require("mongoose");

const broadcastScheduleSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", required: true },
  category: { type: String, required: true },
  item: { type: String, default: "" },
  message: { type: String, default: "", maxlength: 1024 },
  imageUrl: { type: String, default: "" },
  videoUrl: { type: String, default: "" },
  audioUrl: { type: String, default: "" },
  repeat: { type: String, enum: ["once", "hourly", "daily", "weekly", "monthly"], required: true },
  time: { type: String, default: "" },
  weekday: { type: Number, default: null },
  monthDay: { type: Number, default: null },
  minute: { type: Number, default: null },
  at: { type: Date, default: null },
  nextRunAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ["scheduled", "running", "paused", "completed", "failed"], default: "scheduled", index: true },
  lastRunAt: { type: Date, default: null },
  lastResult: { type: String, default: "" },
  retryCount: { type: Number, default: 0 },
  lockExpiresAt: { type: Date, default: null },
  lastError: { type: String, default: "", maxlength: 500 },
}, { timestamps: true });

broadcastScheduleSchema.index({ status: 1, nextRunAt: 1 });

module.exports = mongoose.model("BroadcastSchedule", broadcastScheduleSchema);
