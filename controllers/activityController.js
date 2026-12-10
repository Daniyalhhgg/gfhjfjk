const ActivityEvent = require("../models/ActivityEvent");

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const dateOrNull = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const buildFilter = (req) => {
  const filter = { restaurantId: req.admin.restaurantId };
  if (req.query.entityType) filter["entity.type"] = String(req.query.entityType).slice(0, 60);
  if (req.query.entityId) filter["entity.id"] = String(req.query.entityId).slice(0, 80);
  if (req.query.action) filter.action = String(req.query.action).slice(0, 80);
  const phone = String(req.query.customerPhone || "").replace(/\D/g, "");
  if (phone) filter.customerPhone = phone;
  const from = dateOrNull(req.query.from);
  const to = dateOrNull(req.query.to);
  const before = dateOrNull(req.query.before);
  if (from || to || before) filter.at = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}), ...(before ? { $lt: before } : {}) };
  return filter;
};

// GET /api/activity - newest first. Pass the "at" of the last row as `before` to read the next page.
// There is no route that changes or deletes an event.
exports.listActivity = async (req, res, next) => {
  try {
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(req.query.limit, 10) || DEFAULT_LIMIT));
    const events = await ActivityEvent.find(buildFilter(req)).sort({ at: -1 }).limit(limit).lean();
    res.json({ success: true, data: events, nextBefore: events.length === limit ? events[events.length - 1].at : null });
  } catch (error) { next(error); }
};
