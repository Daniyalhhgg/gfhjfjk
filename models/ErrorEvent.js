const mongoose = require('mongoose');

const RETENTION_DAYS = Math.max(1, Number.parseInt(process.env.ERROR_LOG_RETENTION_DAYS || '90', 10) || 90);

// One row per error shown to a person or reported by the CRM screen or the n8n workflow (step P1.7).
const errorEventSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true, trim: true },
  code: { type: String, required: true, index: true, trim: true, maxlength: 80 },
  refId: { type: String, required: true, trim: true, maxlength: 40, index: true },
  severity: { type: String, enum: ['info', 'warning', 'error', 'critical'], default: 'error' },
  source: { type: String, enum: ['api', 'web', 'workflow', 'broadcast', 'whatsapp'], default: 'api' },
  route: { type: String, default: '', trim: true, maxlength: 300 },
  method: { type: String, default: '', trim: true, maxlength: 10 },
  actor: { type: String, default: '', trim: true, maxlength: 160 },
  customerPhone: { type: String, default: '', trim: true, maxlength: 30, index: true },
  bookingId: { type: String, default: '', trim: true, maxlength: 60 },
  detail: { type: String, default: '', maxlength: 1000 },
  context: { type: mongoose.Schema.Types.Mixed, default: null },
  count: { type: Number, default: 1, min: 1 },
  createdAt: { type: Date, default: Date.now },
});

errorEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 });

module.exports = mongoose.model('ErrorEvent', errorEventSchema);
