const mongoose = require("mongoose");

// A large export prepared in the background (step P8.8). The file is kept for 24 hours, then MongoDB deletes the
// record by itself (TTL index on expiresAt).
const exportJobSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", required: true, index: true },
  requestedByName: { type: String, default: "" },
  dataset: { type: String, required: true },
  format: { type: String, enum: ["xlsx", "csv", "pdf"], required: true },
  filters: { type: mongoose.Schema.Types.Mixed, default: {} },
  columns: { type: [String], default: [] },
  status: { type: String, enum: ["running", "ready", "failed"], default: "running" },
  rowCount: { type: Number, default: 0 },
  fileName: { type: String, default: "" },
  contentType: { type: String, default: "" },
  file: { type: Buffer, default: null, select: false },
  error: { type: String, default: "" },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

exportJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.ExportJob || mongoose.model("ExportJob", exportJobSchema);
