const express = require("express");
const auth = require("../middleware/auth");
const { sendCaughtError } = require("../middleware/safeErrors");
const { createExport, listJobs, jobFile } = require("../services/exports/exportService");
const { DATASETS } = require("../services/exports/datasets");
const { bookingDocument } = require("../services/exports/documents");
const { can } = require("../config/permissions");

const router = express.Router();

const sendFile = (res, { buffer, fileName, contentType }) => {
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/"/g, "")}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  res.send(buffer);
};

// What the signed-in person may export, with the columns of each page (for the column picker).
router.get("/datasets", auth, (req, res) => {
  const data = Object.entries(DATASETS)
    .filter(([, dataset]) => can(req.admin.role, dataset.permission))
    .map(([key, dataset]) => ({ key, label: dataset.label, filters: dataset.filters, columns: dataset.columns.map(({ key: columnKey, label }) => ({ key: columnKey, label })) }));
  res.json({ success: true, data: { datasets: data, phonesMasked: !can(req.admin.role, "exports.unmasked") } });
});

// Step P8.8. A small export is the file itself; a large one answers 202 with the background job.
router.post("/", auth, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await createExport({ admin: req.admin, datasetKey: body.dataset, format: body.format, filters: body.filters, columns: body.columns, io: req.app.get("io") });
    if (result.job) return res.status(202).json({ success: true, data: result.job });
    return sendFile(res, result.file);
  } catch (error) {
    sendCaughtError(req, res, error);
  }
});

// One booking as a print page for PDF: confirmation, quotation or receipt (kind = booking | event).
router.get("/documents/:kind/:id", auth, async (req, res) => {
  try {
    sendFile(res, await bookingDocument({ admin: req.admin, kind: req.params.kind, id: req.params.id }));
  } catch (error) {
    sendCaughtError(req, res, error);
  }
});

router.get("/jobs", auth, async (req, res) => {
  try {
    const jobs = await listJobs(req.admin);
    res.json({ success: true, data: jobs.map((job) => ({ id: String(job._id), dataset: job.dataset, format: job.format, status: job.status, rowCount: job.rowCount, fileName: job.fileName, error: job.error, createdAt: job.createdAt, expiresAt: job.expiresAt })) });
  } catch (error) {
    sendCaughtError(req, res, error);
  }
});

router.get("/jobs/:id/file", auth, async (req, res) => {
  try {
    sendFile(res, await jobFile(req.admin, req.params.id));
  } catch (error) {
    sendCaughtError(req, res, error);
  }
});

module.exports = router;
