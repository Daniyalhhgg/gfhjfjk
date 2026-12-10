const mongoose = require('mongoose');

// A record of who changed something sensitive (staff accounts, payment accounts). Kept for the Activity Log page.
const auditEventSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, index: true, trim: true },
  action: { type: String, required: true, trim: true, maxlength: 80 },
  entity: { type: String, default: '', trim: true, maxlength: 60 },
  entityId: { type: String, default: '', trim: true, maxlength: 60 },
  actorId: { type: String, default: '', trim: true, maxlength: 60 },
  actorName: { type: String, default: '', trim: true, maxlength: 160 },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now },
});

auditEventSchema.index({ restaurantId: 1, createdAt: -1 });

module.exports = mongoose.model('AuditEvent', auditEventSchema);
