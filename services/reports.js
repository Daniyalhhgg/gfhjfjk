const Booking = require("../models/Booking");
const AgentRequest = require("../models/AgentRequest");
const BookingDraft = require("../models/BookingDraft");
const ErrorEvent = require("../models/ErrorEvent");
const Chat = require("../models/Chat");
const Admin = require("../models/Admin");
const AppError = require("../errors/AppError");
const { getTimezone } = require("./hotelConfig");

// Reports built from what the CRM already stores (step P5.5). Each report has a key, a plain definition,
// its columns and a function that returns rows. Day and month boundaries use the hotel's timezone.
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

const dateOrNull = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const rangeOf = ({ from, to } = {}) => {
  const end = dateOrNull(to) || new Date();
  const start = dateOrNull(from) || new Date(end.getTime() - DEFAULT_DAYS * DAY_MS);
  if (start > end) throw new AppError("VALIDATION_FAILED", { message: "from must be before to." });
  if (end - start > MAX_DAYS * DAY_MS) throw new AppError("VALIDATION_FAILED", { message: `The range can be at most ${MAX_DAYS} days.` });
  return { start, end };
};

const REPORTS = {
  bookings_by_source: {
    definition: "Standard bookings created in the period, counted per month and per source (WhatsApp bot, phone, website, in person). Wedding and corporate bookings are not included.",
    columns: [{ key: "month", label: "Month" }, { key: "source", label: "Source" }, { key: "count", label: "Bookings" }],
    run: async ({ restaurantId, start, end, timezone }) => {
      const rows = await Booking.aggregate([
        { $match: { restaurantId, createdAt: { $gte: start, $lte: end } } },
        { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone } }, source: "$bookingSource" }, count: { $sum: 1 } } },
        { $sort: { "_id.month": 1, "_id.source": 1 } },
      ]);
      return rows.map((row) => ({ month: row._id.month, source: row._id.source || "unknown", count: row.count }));
    },
  },
  quotes_without_booking: {
    definition: "Customers who were given a price in WhatsApp but did not confirm. Only the last 3 days can be shown, because unfinished drafts are removed after 3 days.",
    columns: [{ key: "category", label: "Service" }, { key: "customers", label: "Customers" }, { key: "lastQuoteAt", label: "Latest quote" }],
    run: async ({ restaurantId, start, end }) => {
      const rows = await BookingDraft.aggregate([
        { $match: { restaurantId, status: "quoted", updatedAt: { $gte: start, $lte: end } } },
        { $group: { _id: "$category", customers: { $sum: 1 }, lastQuoteAt: { $max: "$updatedAt" } } },
        { $sort: { customers: -1 } },
      ]);
      return rows.map((row) => ({ category: row._id || "unknown", customers: row.customers, lastQuoteAt: row.lastQuoteAt }));
    },
  },
  payments_verified_by_staff: {
    definition: "Standard bookings whose advance payment was verified in the period, per staff member, with the total advance amount.",
    columns: [{ key: "staff", label: "Staff member" }, { key: "count", label: "Payments verified" }, { key: "amount", label: "Advance amount" }],
    run: async ({ restaurantId, start, end }) => {
      const rows = await Booking.aggregate([
        { $match: { restaurantId, paymentVerifiedAt: { $gte: start, $lte: end } } },
        { $group: { _id: "$paymentVerifiedBy", count: { $sum: 1 }, amount: { $sum: "$advanceAmount" } } },
        { $sort: { count: -1 } },
      ]);
      const admins = await Admin.find({ _id: { $in: rows.map((row) => row._id).filter(Boolean) } }).select("name email").lean();
      const names = new Map(admins.map((admin) => [String(admin._id), admin.name || admin.email]));
      return rows.map((row) => ({ staff: names.get(String(row._id)) || "Unknown", count: row.count, amount: row.amount }));
    },
  },
  handoff_reasons: {
    definition: "Requests for a human agent created in the period, ranked by how often each reason and keyword occurred.",
    columns: [{ key: "rank", label: "Rank" }, { key: "reason", label: "Reason" }, { key: "keyword", label: "Keyword" }, { key: "count", label: "Requests" }],
    run: async ({ restaurantId, start, end }) => {
      const rows = await AgentRequest.aggregate([
        { $match: { restaurantId, createdAt: { $gte: start, $lte: end } } },
        { $group: { _id: { reason: "$reason", keyword: "$keyword" }, count: { $sum: 1 } } },
        { $sort: { count: -1, "_id.reason": 1, "_id.keyword": 1 } },
      ]);
      return rows.map((row, index) => ({ rank: index + 1, reason: row._id.reason, keyword: row._id.keyword || "", count: row.count }));
    },
  },
  bot_error_rate: {
    definition: "Per day: errors reported by the WhatsApp workflow, bot replies sent, and errors as a percentage of bot replies.",
    columns: [{ key: "day", label: "Day" }, { key: "errors", label: "Workflow errors" }, { key: "replies", label: "Bot replies" }, { key: "ratePercent", label: "Error rate %" }],
    run: async ({ restaurantId, start, end, timezone }) => {
      const dayOf = (field) => ({ $dateToString: { format: "%Y-%m-%d", date: field, timezone } });
      const [errors, replies] = await Promise.all([
        ErrorEvent.aggregate([{ $match: { restaurantId, source: "workflow", createdAt: { $gte: start, $lte: end } } }, { $group: { _id: dayOf("$createdAt"), total: { $sum: "$count" } } }]),
        Chat.aggregate([{ $match: { restaurantId, sender: "bot", createdAt: { $gte: start, $lte: end } } }, { $group: { _id: dayOf("$createdAt"), total: { $sum: 1 } } }]),
      ]);
      const days = new Map();
      for (const row of errors) days.set(row._id, { errors: row.total, replies: 0 });
      for (const row of replies) days.set(row._id, { errors: (days.get(row._id) || { errors: 0 }).errors, replies: row.total });
      return [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([day, value]) => ({ day, errors: value.errors, replies: value.replies, ratePercent: value.replies ? Math.round((value.errors / value.replies) * 1000) / 10 : null }));
    },
  },
};

// One CSV cell. A value that starts with = + - or @ would run as a formula in a spreadsheet, so it gets a leading apostrophe.
const csvCell = (value) => {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const toCsv = (columns, rows) => [columns.map((column) => csvCell(column.label)).join(","), ...rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(","))].join("\r\n");

const listReports = () => Object.entries(REPORTS).map(([key, report]) => ({ key, definition: report.definition, columns: report.columns }));

const runReport = async (restaurantId, key, query = {}) => {
  const report = REPORTS[key];
  if (!report) throw new AppError("NOT_FOUND");
  const { start, end } = rangeOf(query);
  const rows = await report.run({ restaurantId, start, end, timezone: await getTimezone(restaurantId) });
  return { key, definition: report.definition, columns: report.columns, from: start, to: end, rows };
};

module.exports = { listReports, runReport, toCsv, csvCell, rangeOf, REPORTS };
