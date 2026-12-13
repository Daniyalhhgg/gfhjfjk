// One export service for every list page (step P8.8): POST /api/exports { dataset, format, filters, columns }.
// Checks the page's export permission, reads the same records the page shows, masks phone numbers unless the role may
// see them, records the export in the Activity Log, and returns the file. Large exports run in the background; the
// dashboard bell says when the file is ready and it can be downloaded for 24 hours.
const AppError = require("../../errors/AppError");
const logger = require("../../utils/logger");
const { can } = require("../../config/permissions");
const { getHotel, getTimezone } = require("../hotelConfig");
const { recordActivity } = require("../activityLog");
const { getDataset, pickColumns, pickFilters } = require("./datasets");
const { typedValue, toCsv, toXlsx, toPrintHtml } = require("./writers");

const FORMATS = {
  xlsx: { extension: "xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  csv: { extension: "csv", contentType: "text/csv; charset=utf-8" },
  pdf: { extension: "html", contentType: "text/html; charset=utf-8" },
};
const FILTER_LABELS = { from: "From", to: "To", status: "Status", category: "Service", search: "Search", type: "Type", stage: "Stage", reason: "Reason" };
const FILE_LIMIT_BYTES = 15 * 1024 * 1024;
const KEEP_HOURS = 24;
const backgroundRows = () => Number(process.env.EXPORT_BACKGROUND_ROWS) || 5000;

const maskPhone = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 4 ? `${"*".repeat(digits.length - 4)}${digits.slice(-4)}` : digits;
};
const safeName = (text) => String(text || "").normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");

// <Hotel>_<Page>_<from>_to_<to>.<ext>
const fileNameFor = ({ hotelName, dataset, filters, extension, today }) =>
  `${[safeName(hotelName) || "Hotel", safeName(dataset.label), filters.from || "start", "to", filters.to || today].join("_")}.${extension}`;

// Checks the request and reads the rows; nothing is written yet.
async function prepare({ admin, datasetKey, format, filters, columns }) {
  const dataset = getDataset(String(datasetKey || ""));
  if (!dataset) throw new AppError("VALIDATION_FAILED", { message: "This page has no export." });
  if (!FORMATS[format]) throw new AppError("VALIDATION_FAILED", { message: "Choose Excel, CSV or PDF." });
  if (!can(admin.role, dataset.permission)) throw new AppError("AUTH_FORBIDDEN", { message: "You may not export this page." });
  const chosenFilters = pickFilters(dataset, filters);
  const chosenColumns = pickColumns(dataset, columns);
  const restaurantId = admin.restaurantId;
  const [hotel, rawRows] = await Promise.all([getHotel(restaurantId), dataset.query(restaurantId, chosenFilters)]);
  return { dataset, chosenFilters, chosenColumns, hotel, rawRows, restaurantId };
}

// Turns the rows into the file.
async function build({ admin, format, prepared, now = new Date() }) {
  const { dataset, chosenFilters, chosenColumns, hotel, rawRows, restaurantId } = prepared;
  const timeZone = getTimezone(restaurantId);
  const showPhones = can(admin.role, "exports.unmasked");
  const rows = rawRows.map((raw) => Object.fromEntries(chosenColumns.map((column) => [column.key, typedValue(column, raw[column.key], { timeZone, maskPhone: showPhones ? (value) => value : maskPhone })])));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const input = {
    title: dataset.label,
    hotel: { name: hotel.name || "", logoUrl: hotel.logoUrl || "", timezone: timeZone },
    columns: chosenColumns,
    rows,
    filtersApplied: Object.entries(chosenFilters).map(([key, value]) => [FILTER_LABELS[key] || key, value]),
    exportedAt: require("./writers").wallClock(now, timeZone),
    exportedBy: admin.name || admin.email || "staff",
    currency: hotel.currencySymbol || hotel.currency || "",
  };
  const buffer = format === "xlsx" ? await toXlsx(input) : format === "csv" ? toCsv(input) : toPrintHtml(input);
  if (buffer.length > FILE_LIMIT_BYTES) throw new AppError("EXPORT_TOO_LARGE");
  const { extension, contentType } = FORMATS[format];
  return { buffer, contentType, rowCount: rows.length, fileName: fileNameFor({ hotelName: hotel.name, dataset, filters: chosenFilters, extension, today }) };
}

const record = (prepared, format, rowCount, background) => recordActivity({
  restaurantId: prepared.restaurantId,
  entityType: "export",
  entityId: prepared.dataset.label,
  action: "exported",
  after: { page: prepared.dataset.label, format, filters: prepared.chosenFilters, columns: prepared.chosenColumns.map((column) => column.key), rows: rowCount, background },
});

// Returns { file } for a small export, or { job } when it runs in the background.
async function createExport({ admin, datasetKey, format, filters = {}, columns = [], io = null, now = new Date(), models = {} }) {
  const prepared = await prepare({ admin, datasetKey, format, filters, columns });
  if (prepared.rawRows.length <= backgroundRows()) {
    const file = await build({ admin, format, prepared, now });
    await record(prepared, format, file.rowCount, false);
    return { file };
  }
  const ExportJob = models.ExportJob || require("../../models/ExportJob");
  const job = await ExportJob.create({
    restaurantId: prepared.restaurantId,
    requestedBy: admin._id,
    requestedByName: admin.name || admin.email || "",
    dataset: String(datasetKey),
    format,
    filters: prepared.chosenFilters,
    columns: prepared.chosenColumns.map((column) => column.key),
    rowCount: prepared.rawRows.length,
    expiresAt: new Date(now.getTime() + KEEP_HOURS * 60 * 60 * 1000),
  });
  await record(prepared, format, prepared.rawRows.length, true);
  setImmediate(() => finishJob({ job, admin, format, prepared, io, ExportJob }));
  return { job: { id: String(job._id), status: job.status, rowCount: job.rowCount } };
}

async function finishJob({ job, admin, format, prepared, io, ExportJob }) {
  try {
    const file = await build({ admin, format, prepared });
    await ExportJob.updateOne({ _id: job._id }, { $set: { status: "ready", file: file.buffer, fileName: file.fileName, contentType: file.contentType, rowCount: file.rowCount } });
    const { publishDashboardNotification } = require("../dashboardNotificationService");
    await publishDashboardNotification({ app: { get: () => io } }, {
      restaurantId: prepared.restaurantId,
      sourceKey: `export_ready:${job._id}`,
      type: "export_ready",
      title: `Export ready: ${prepared.dataset.label}`,
      message: `${file.rowCount} rows in ${file.fileName}. Download it from the Export menu on that page within 24 hours.`,
      entityType: "export",
      entityId: String(job._id),
    });
  } catch (error) {
    logger.error(`[Exports] Background export ${job._id} failed:`, error.message);
    await ExportJob.updateOne({ _id: job._id }, { $set: { status: "failed", error: error instanceof AppError ? error.message : "The file could not be made." } }).catch(() => {});
  }
}

// The background exports this person asked for in the last 24 hours (without the file bytes).
const listJobs = (admin, { ExportJob = require("../../models/ExportJob") } = {}) =>
  ExportJob.find({ restaurantId: admin.restaurantId, requestedBy: admin._id }).sort({ createdAt: -1 }).limit(20).lean();

async function jobFile(admin, id, { ExportJob = require("../../models/ExportJob") } = {}) {
  const job = await ExportJob.findOne({ _id: id, restaurantId: admin.restaurantId, requestedBy: admin._id }).select("+file").lean();
  if (!job) throw new AppError("NOT_FOUND", { message: "This export is no longer available." });
  if (job.status !== "ready") throw new AppError("CONFLICT", { message: job.status === "failed" ? job.error || "This export failed." : "This export is still being prepared." });
  return { buffer: Buffer.from(job.file.buffer || job.file), fileName: job.fileName, contentType: job.contentType };
}

module.exports = { createExport, listJobs, jobFile, maskPhone, fileNameFor, FORMATS };
