const ErrorEvent = require("../models/ErrorEvent");
const { isKnownCode, describe } = require("../errors/catalog");
const { recordError } = require("../services/errorEvents");
const { sendCaughtError } = require("../middleware/safeErrors");

const PAGE_SIZE = 50;
const SOURCES = ["api", "web", "workflow"];

const dateOrNull = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const buildFilter = (req) => {
  const filter = { restaurantId: req.admin.restaurantId };
  if (req.query.code) filter.code = String(req.query.code).slice(0, 80);
  if (req.query.severity) filter.severity = String(req.query.severity).slice(0, 20);
  if (req.query.source && SOURCES.includes(req.query.source)) filter.source = req.query.source;
  const customer = String(req.query.customer || "").replace(/\D/g, "");
  if (customer) filter.customerPhone = new RegExp(customer.replace(/[^0-9]/g, ""));
  const from = dateOrNull(req.query.from);
  const to = dateOrNull(req.query.to);
  if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  return filter;
};

// GET /api/errors  (admin session) - filtered list plus counts per code.
exports.listErrors = async (req, res) => {
  try {
    const filter = buildFilter(req);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const [items, total, perCode] = await Promise.all([
      ErrorEvent.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
      ErrorEvent.countDocuments(filter),
      ErrorEvent.aggregate([
        { $match: filter },
        { $group: { _id: "$code", count: { $sum: "$count" }, lastSeenAt: { $max: "$createdAt" } } },
        { $sort: { count: -1 } },
      ]),
    ]);
    res.json({
      success: true,
      data: {
        items,
        total,
        page,
        pageSize: PAGE_SIZE,
        perCode: perCode.map((row) => ({ code: row._id, count: row.count, lastSeenAt: row.lastSeenAt, severity: describe(row._id).severity })),
      },
    });
  } catch (error) {
    sendCaughtError(req, res, error);
  }
};

// POST /api/errors/report  (n8n workflow with the bot key, or the signed-in CRM screen)
exports.reportError = async (req, res) => {
  try {
    const body = req.body || {};
    const source = body.source === "workflow" ? "workflow" : "web";
    const code = isKnownCode(body.code) ? body.code : (source === "workflow" ? "WORKFLOW_ERROR_REPORTED" : "CLIENT_ERROR_REPORTED");
    const refId = recordError({
      code,
      source,
      restaurantId: req.restaurantId || (req.admin && req.admin.restaurantId),
      route: body.route,
      actor: req.admin ? (req.admin.email || req.admin.name) : "bot",
      customerPhone: String(body.customerPhone || "").replace(/\D/g, ""),
      bookingId: body.bookingId,
      detail: body.detail,
      context: body.context,
    });
    res.status(202).json({ success: true, refId });
  } catch (error) {
    sendCaughtError(req, res, error);
  }
};
