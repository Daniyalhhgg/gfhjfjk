const mongoose = require('mongoose');
const AuditEvent = require('../models/AuditEvent');
const logger = require('../utils/logger');

// Writes an audit record. Callers pass values that are already masked; this function never throws.
const recordAudit = async ({ req, restaurantId, action, entity = '', entityId = '', before = null, after = null }) => {
  try {
    if (mongoose.connection.readyState !== 1) return null;
    const admin = req?.admin;
    return await AuditEvent.create({
      restaurantId: restaurantId || admin?.restaurantId,
      action,
      entity,
      entityId: String(entityId || ''),
      actorId: admin?._id ? String(admin._id) : '',
      actorName: admin?.name || admin?.email || '',
      before,
      after,
    });
  } catch (error) {
    logger.warn(`Could not write audit event ${action}: ${error.message}`);
    return null;
  }
};

module.exports = { recordAudit };
