const service = require("../services/broadcastCampaignService");
const templates = require("../services/whatsappTemplates");
const { toCsv } = require("../services/reports");
const { describe } = require("../errors/catalog");

const io = (req) => (req.app && req.app.get ? req.app.get("io") : null);
const wrap = (handler) => async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } };

const summary = (campaign) => ({
  id: String(campaign._id), status: campaign.status, source: campaign.source, category: campaign.category, item: campaign.item,
  counts: campaign.counts, parts: campaign.parts, errorsByCode: campaign.errorsByCode, warnings: campaign.warnings,
  createdAt: campaign.createdAt, startedAt: campaign.startedAt, finishedAt: campaign.finishedAt, lastError: campaign.lastError,
  scheduleId: campaign.scheduleId, resendOf: campaign.resendOf,
});

exports.list = wrap(async (req, res) => {
  const rows = await service.listCampaigns(req.admin.restaurantId, req.query);
  res.json({ success: true, data: rows.map(summary) });
});

exports.get = wrap(async (req, res) => {
  const campaign = await service.getCampaign(req.admin.restaurantId, req.params.id);
  res.json({ success: true, data: { ...summary(campaign), message: campaign.message, media: campaign.media, failures: campaign.failures } });
});

exports.resend = wrap(async (req, res) => {
  const campaign = await service.resendFailed({ restaurantId: req.admin.restaurantId, adminId: req.admin._id, campaignId: req.params.id, io: io(req) });
  res.status(201).json({ success: true, data: summary(campaign) });
});

exports.cancel = wrap(async (req, res) => {
  const campaign = await service.cancelCampaign(req.admin.restaurantId, req.params.id);
  res.json({ success: true, data: summary(campaign) });
});

const FAILED_COLUMNS = [
  { key: "phone", label: "Phone" }, { key: "name", label: "Name" }, { key: "part", label: "Part" },
  { key: "result", label: "Result" }, { key: "code", label: "Reason code" }, { key: "reason", label: "Reason" }, { key: "action", label: "What to do" },
];

exports.exportFailed = wrap(async (req, res) => {
  const rows = (await service.failedRows(req.admin.restaurantId, req.params.id)).map((row) => {
    const known = describe(row.code);
    return { ...row, reason: row.code ? known.message : "", action: row.code ? known.actionKey : "" };
  });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="broadcast-${req.params.id}-failed.csv"`);
  res.send(`﻿${toCsv(FAILED_COLUMNS, rows)}`);
});

// ---- WhatsApp template library (step P7.6) ----
exports.listTemplates = wrap(async (req, res) => {
  res.json({ success: true, data: await templates.listTemplates(req.admin.restaurantId) });
});

exports.syncTemplates = wrap(async (req, res) => {
  const result = await templates.syncTemplates(req.admin.restaurantId);
  res.json({ success: true, data: { result, templates: await templates.listTemplates(req.admin.restaurantId) } });
});

exports.updateTemplate = wrap(async (req, res) => {
  res.json({ success: true, data: await templates.updateTemplate(req.admin.restaurantId, req.params.id, req.body || {}) });
});
