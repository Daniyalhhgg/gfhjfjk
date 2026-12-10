const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const Chat = require("../models/Chat");
const Category = require("../models/Category");
const Setting = require("../models/Setting");
const AppError = require("../errors/AppError");
const menuCategoryForPackage = require("../utils/menuCategory");
const { getTimezone } = require("./hotelConfig");
const catalog = require("../metrics/catalog");

// Dashboard numbers (steps P6.1 and P6.4). Standard bookings and wedding/corporate bookings are counted together,
// grouped in MongoDB by day (in the hotel's timezone), status, service and source, then folded into the numbers
// in catalog.js. The same function answers the Dashboard, the Customers page and the sidebar, so they cannot disagree.

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const PERIODS = ["today", "7d", "30d", "month", "all", "custom"];
const PERIOD_LABELS = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", all: "All time" };

const dayKeyOf = (date, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const keyToUtc = (key) => { const [y, m, d] = key.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const addDays = (key, days) => new Date(keyToUtc(key) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) => Math.round((keyToUtc(to) - keyToUtc(from)) / DAY_MS) + 1;

// The instant when a calendar day starts in the hotel's timezone.
const zonedDayStart = (key, timeZone) => {
  const wall = keyToUtc(key);
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let guess = wall;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map(({ type, value }) => [type, value]));
    const shown = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) === 24 ? 0 : Number(parts.hour), Number(parts.minute), Number(parts.second));
    const adjustment = wall - shown;
    guess += adjustment;
    if (!adjustment) break;
  }
  return new Date(guess);
};

const invalid = (message) => new AppError("VALIDATION_FAILED", { message });

// Turns "last 30 days" or a custom range into day keys in the hotel's timezone, plus the equal period just before it.
const resolvePeriod = ({ period = "30d", from, to }, timeZone, now = new Date()) => {
  if (!PERIODS.includes(period)) throw invalid("Unknown period.");
  const today = dayKeyOf(now, timeZone);
  let start; let end = today; let label = PERIOD_LABELS[period];
  if (period === "today") start = today;
  else if (period === "7d") start = addDays(today, -6);
  else if (period === "30d") start = addDays(today, -29);
  else if (period === "month") start = `${today.slice(0, 7)}-01`;
  else if (period === "all") { start = null; end = null; }
  else {
    if (!DAY_KEY.test(from || "") || !DAY_KEY.test(to || "")) throw invalid("A custom period needs from and to as YYYY-MM-DD.");
    if (from > to) throw invalid("from must not be after to.");
    start = from; end = to; label = start === end ? start : `${start} to ${end}`;
  }
  if (start && daysBetween(start, end) > 3660) throw invalid("The period can be at most 10 years.");
  const length = start ? daysBetween(start, end) : null;
  const previous = start ? { from: addDays(start, -length), to: addDays(start, -1) } : null;
  const previousLabel = previous ? `${previous.from} to ${previous.to}` : null;
  return { period, label, from: start, to: end, days: length, previous, previousLabel };
};

const dayExpression = (field, timeZone) => ({ $dateToString: { format: "%Y-%m-%d", date: field, timezone: timeZone } });
const numberOr0 = (expression) => ({ $convert: { input: expression, to: "double", onError: 0, onNull: 0 } });

const eventStatusExpression = () => ({
  $switch: {
    branches: [
      ...Object.entries(catalog.EVENT_STAGE_STATUS).map(([stage, status]) => ({ case: { $eq: ["$stage", stage] }, then: status })),
      { case: { $and: [{ $eq: ["$stage", catalog.EVENT_PROOF_STAGE] }, { $eq: ["$paymentStatus", "proof_received"] }] }, then: "pending_payment_verification" },
    ],
    default: catalog.EVENT_DEFAULT_STATUS,
  },
});

const eventDateExpression = () => {
  const picked = {
    $cond: [
      { $gt: [{ $strLenCP: { $toString: { $ifNull: ["$acceptedAlternateDate", ""] } } }, 0] },
      "$acceptedAlternateDate",
      { $ifNull: ["$answers.weddingDate", { $ifNull: ["$answers.eventDate", ""] }] },
    ],
  };
  return {
    $let: {
      vars: { picked: { $toString: picked } },
      in: { $cond: [{ $regexMatch: { input: "$$picked", regex: "^\\d{4}-\\d{2}-\\d{2}" } }, { $substrCP: ["$$picked", 0, 10] }, null] },
    },
  };
};

const revenueExpression = () => ({
  $cond: [{ $gt: [numberOr0("$totalAmount"), 0] }, numberOr0("$totalAmount"), { $cond: [{ $gt: [numberOr0("$price"), 0] }, numberOr0("$price"), numberOr0("$amount")] }],
});

const dayMatch = (range) => {
  const condition = {};
  if (range.from) condition.$gte = range.from;
  if (range.to) condition.$lte = range.to;
  return condition;
};

// All time has no day limit, so no day match is added (a match on an empty object would find nothing).
const dayStage = (range) => (range.from || range.to ? [{ $match: { _day: dayMatch(range) } }] : []);

// Pipelines. Every pipeline starts with restaurantId so the existing indexes are used.
const standardPipeline = ({ restaurantId, range, basis, timeZone }) => [
  { $match: { restaurantId } },
  { $addFields: { _day: dayExpression(basis === "event" ? "$bookingDate" : "$createdAt", timeZone) } },
  ...dayStage(range),
  {
    $group: {
      _id: { status: "$status", category: "$bookingCategory", package: "$package", source: "$bookingSource" },
      count: { $sum: 1 },
      revenue: { $sum: revenueExpression() },
      guests: { $sum: numberOr0("$numberOfPersons") },
      guestBookings: { $sum: { $cond: [{ $gt: [numberOr0("$numberOfPersons"), 0] }, 1, 0] } },
      phones: { $addToSet: "$customerPhone" },
    },
  },
];

const eventPipeline = ({ restaurantId, range, basis, timeZone }) => [
  { $match: { restaurantId } },
  { $addFields: { _day: basis === "event" ? eventDateExpression() : dayExpression("$createdAt", timeZone), _status: eventStatusExpression() } },
  ...dayStage(range),
  {
    $group: {
      _id: { status: "$_status", type: "$bookingType", source: "$source" },
      count: { $sum: 1 },
      revenue: { $sum: numberOr0("$quotation.total") },
      guests: { $sum: numberOr0({ $ifNull: ["$quotation.guests", "$answers.guests"] }) },
      guestBookings: { $sum: { $cond: [{ $gt: [numberOr0({ $ifNull: ["$quotation.guests", "$answers.guests"] }), 0] }, 1, 0] } },
      phones: { $addToSet: "$customerPhone" },
    },
  },
];

const normalizeStatus = (status) => (status === "no-show" ? "no_show" : status);

// Turns grouped rows from both collections into one list of buckets with a service, a status and a source group.
const toBuckets = ({ standard, events, eventServices }) => {
  const buckets = [];
  standard.forEach((row) => {
    buckets.push({
      status: normalizeStatus(row._id.status),
      service: row._id.category || menuCategoryForPackage(row._id.package) || "Other",
      source: catalog.SOURCE_GROUPS[row._id.source] || "bot",
      count: row.count, revenue: row.revenue, guests: row.guests, guestBookings: row.guestBookings, phones: row.phones || [],
    });
  });
  events.forEach((row) => {
    buckets.push({
      status: normalizeStatus(row._id.status),
      service: eventServices[row._id.type] || row._id.type || "Other",
      source: catalog.SOURCE_GROUPS[row._id.source] || "bot",
      count: row.count, revenue: row.revenue, guests: row.guests, guestBookings: row.guestBookings, phones: row.phones || [],
    });
  });
  return buckets;
};

const applyFilters = (buckets, { services = [], status = [], source = [] }) => buckets.filter((bucket) => (
  (!services.length || services.includes(bucket.service))
  && (!status.length || status.includes(bucket.status))
  && (!source.length || source.includes(bucket.source))
));

const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

// Pure: buckets -> the numbers of catalog.js.
const foldBuckets = (buckets, chats = 0) => {
  const byStatus = Object.fromEntries(catalog.STATUSES.map((status) => [status, 0]));
  const byService = {};
  const bySource = {};
  const phones = new Set();
  let total = 0; let revenue = 0; let converted = 0; let guests = 0; let guestBookings = 0;
  buckets.forEach((bucket) => {
    total += bucket.count;
    byStatus[bucket.status] = (byStatus[bucket.status] || 0) + bucket.count;
    byService[bucket.service] = (byService[bucket.service] || 0) + bucket.count;
    bySource[bucket.source] = (bySource[bucket.source] || 0) + bucket.count;
    guests += bucket.guests; guestBookings += bucket.guestBookings;
    bucket.phones.forEach((phone) => phones.add(phone));
    if (catalog.CONVERTED_STATUSES.includes(bucket.status)) { converted += bucket.count; revenue += bucket.revenue; }
  });
  const values = {
    "bookings.total": total,
    "revenue.confirmed": round(revenue, 0),
    "revenue.average": converted ? round(revenue / converted, 0) : 0,
    conversion_rate: total ? round((converted / total) * 100) : 0,
    cancel_rate: total ? round(((byStatus.cancelled || 0) / total) * 100) : 0,
    "guests.average": guestBookings ? round(guests / guestBookings) : 0,
    "customers.unique": phones.size,
    "chats.inbound": chats,
  };
  catalog.STATUSES.forEach((status) => { values[`bookings.${status}`] = byStatus[status] || 0; });
  return { values, byStatus, byService, bySource };
};

// Pure (step P6.4): a percentage change from a tiny base is meaningless, so a small earlier value gives the plain change.
const compare = (current, previous, { kind, minBase }) => {
  if (previous === null || previous === undefined) return null;
  const delta = round(current - previous, kind === "count" || kind === "money" ? 0 : 1);
  if (kind === "rate") return { mode: "points", delta, previous };
  if (previous < minBase) return { mode: "absolute", delta, previous };
  return { mode: "percent", delta, percent: round(((current - previous) / previous) * 100), previous };
};

const loadEventServices = async (restaurantId) => {
  const rows = await Category.find({ restaurantId, template: { $in: ["wedding", "corporate"] } }).select("name template").lean();
  return Object.fromEntries(rows.map((row) => [row.template, row.name]));
};

const loadMinBase = async (restaurantId) => {
  const setting = await Setting.findOne({ restaurantId }).select("dashboard").lean();
  return Number(setting?.dashboard?.minComparisonBase) || catalog.DEFAULT_MIN_COMPARISON_BASE;
};

const countChats = (restaurantId, range, timeZone) => {
  const created = {};
  if (range.from) created.$gte = zonedDayStart(range.from, timeZone);
  if (range.to) created.$lt = zonedDayStart(addDays(range.to, 1), timeZone);
  return Chat.countDocuments({ restaurantId, sender: "customer", ...(Object.keys(created).length ? { createdAt: created } : {}) });
};

const computeFor = async ({ restaurantId, range, basis, filters, timeZone, eventServices }) => {
  const [standard, events, chats] = await Promise.all([
    Booking.aggregate(standardPipeline({ restaurantId, range, basis, timeZone })),
    WeddingBooking.aggregate(eventPipeline({ restaurantId, range, basis, timeZone })),
    countChats(restaurantId, range, timeZone),
  ]);
  return foldBuckets(applyFilters(toBuckets({ standard, events, eventServices }), filters), chats);
};

const list = (value) => (Array.isArray(value) ? value : value ? String(value).split(",") : []).map((item) => String(item).trim()).filter(Boolean);

// Reads the query string: period, from, to, dateBasis, services, status, source, compare.
const parseQuery = (query = {}) => {
  const basis = query.dateBasis || "created";
  if (!catalog.DATE_BASIS[basis]) throw invalid("dateBasis must be created or event.");
  const status = list(query.status).map(normalizeStatus);
  const source = list(query.source);
  if (status.some((item) => !catalog.STATUSES.includes(item))) throw invalid("Unknown status.");
  if (source.some((item) => !catalog.SOURCES.includes(item))) throw invalid("Unknown source.");
  return { period: query.period || "30d", from: query.from, to: query.to, basis, filters: { services: list(query.services), status, source }, compareWithPrevious: query.compare !== "none" };
};

const getMetrics = async (restaurantId, query) => {
  const parsed = parseQuery(query);
  const timeZone = getTimezone();
  const resolved = resolvePeriod(parsed, timeZone);
  const [eventServices, minBase] = await Promise.all([loadEventServices(restaurantId), loadMinBase(restaurantId)]);
  const shared = { restaurantId, basis: parsed.basis, filters: parsed.filters, timeZone, eventServices };
  const current = await computeFor({ ...shared, range: { from: resolved.from, to: resolved.to } });
  const previous = parsed.compareWithPrevious && resolved.previous ? await computeFor({ ...shared, range: resolved.previous }) : null;

  const metrics = {};
  Object.entries(catalog.METRICS).forEach(([code, definition]) => {
    metrics[code] = {
      code, label: definition.label, kind: definition.kind, invert: Boolean(definition.invert), definition: definition.definition,
      value: current.values[code],
      previous: previous ? previous.values[code] : null,
      change: previous ? compare(current.values[code], previous.values[code], { kind: definition.kind, minBase }) : null,
    };
  });
  return {
    period: { key: resolved.period, label: resolved.label, from: resolved.from, to: resolved.to, days: resolved.days, timezone: timeZone },
    comparison: previous ? { label: `previous ${resolved.days} days`, from: resolved.previous.from, to: resolved.previous.to } : null,
    dateBasis: { key: parsed.basis, definition: catalog.DATE_BASIS[parsed.basis] },
    filters: parsed.filters,
    minComparisonBase: minBase,
    metrics,
    byStatus: current.byStatus,
    byService: current.byService,
    bySource: current.bySource,
  };
};

module.exports = {
  getMetrics, resolvePeriod, parseQuery, foldBuckets, applyFilters, toBuckets, compare,
  standardPipeline, eventPipeline, eventStatusExpression, zonedDayStart, addDays, dayKeyOf,
};
