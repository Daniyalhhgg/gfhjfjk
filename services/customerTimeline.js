const Chat = require("../models/Chat");
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const AgentRequest = require("../models/AgentRequest");
const Reminder = require("../models/Reminder");
const ErrorEvent = require("../models/ErrorEvent");
const CustomerNote = require("../models/CustomerNote");
const ActivityEvent = require("../models/ActivityEvent");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const AppError = require("../errors/AppError");
const { normalizePhone } = require("./languageService");

// One list of everything that happened with a customer, newest first (step P5.3).
// The screen turns `event` into words in the staff member's language; this service only says what happened.
// Inquiries, quotes, broadcasts and website visits are not part of it yet: no per-customer record of them exists.
const TYPES = ["message", "booking", "payment", "note", "handoff", "reminder", "visit", "change", "error"];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const SUMMARY_LENGTH = 200;
const PHONE_TAIL = 10;

// Numbers are stored with and without "+" and spaces, so match on the last ten digits with any separators between them.
const phonePattern = (digits) => new RegExp(`${digits.slice(-PHONE_TAIL).split("").join("\\D*")}\\D*$`);

const cut = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, SUMMARY_LENGTH);

const entry = (type, event, at, summary, link = null, meta = {}) => ({ type, event, at: new Date(at), summary: cut(summary), link, meta });

// ---- Turning one stored record into timeline lines ----
const fromChat = (row) => {
  if (row.sender === "customer") return [entry("message", "customer_message", row.createdAt, row.customerMessage || `[${row.messageType}]`, { kind: "chat" }, { messageType: row.messageType })];
  if (row.sender === "admin") return [entry("message", "staff_message", row.createdAt, row.botReply, { kind: "chat" })];
  return [entry("message", "bot_reply", row.createdAt, row.botReply, { kind: "chat" })];
};

const fromBooking = (row) => {
  const lines = [entry("booking", "booking_created", row.createdAt, [row.package, row.numberOfPersons ? `${row.numberOfPersons} guests` : ""].filter(Boolean).join(" · "), { kind: "booking", id: String(row._id) }, { status: row.status, source: row.bookingSource })];
  if (row.paymentVerifiedAt) lines.push(entry("payment", "payment_verified", row.paymentVerifiedAt, `${row.package || "Booking"}: advance verified`, { kind: "booking", id: String(row._id) }, { amount: row.advanceAmount }));
  if (row.checkedInAt) lines.push(entry("visit", "checked_in", row.checkedInAt, row.package, { kind: "booking", id: String(row._id) }));
  return lines;
};

const fromEventBooking = (row) => {
  const link = { kind: "wedding_booking", id: String(row._id) };
  const lines = [entry("booking", "event_booking_created", row.createdAt, `${row.bookingType}: ${row.stage}`, link, { bookingType: row.bookingType })];
  if (row.paymentVerifiedAt) lines.push(entry("payment", "payment_verified", row.paymentVerifiedAt, `${row.bookingType}: advance verified`, link));
  return lines;
};

const fromHandoff = (row) => [
  entry("handoff", "handoff_requested", row.createdAt, row.lastMessage || row.firstMessage, { kind: "agent_request", id: String(row._id) }, { reason: row.reason, keyword: row.keyword }),
  ...(row.resolvedAt ? [entry("handoff", "handoff_resolved", row.resolvedAt, "", { kind: "agent_request", id: String(row._id) })] : []),
];

const fromReminder = (row) => [entry("reminder", "reminder_set", row.createdAt, `${row.reason}: ${row.reminderDate} ${row.reminderTime}`, { kind: "reminder", id: String(row._id) }, { status: row.status })];

const fromNote = (row) => [entry("note", "note_added", row.at, row.text, null, { visibility: row.visibility, author: row.author && row.author.name })];

const fromError = (row) => [entry("error", "error_logged", row.createdAt, `${row.code}${row.detail ? `: ${row.detail}` : ""}`, null, { code: row.code, refId: row.refId })];

// A campaign message that did not reach the customer (step P7.4).
const fromBroadcast = (row) => {
  const bad = (row.parts || []).filter((part) => ["failed", "skipped"].includes(part.status));
  const summary = bad.map((part) => `${part.type}: ${part.errorCode || part.status}`).join(", ") || row.skipReason;
  return [entry("error", "broadcast_failed", row.processedAt || row.updatedAt, summary, null, { campaignId: String(row.campaignId), codes: bad.map((part) => part.errorCode).filter(Boolean) })];
};

// A change to a booking's payment shows under "payment"; every other recorded change shows under "change".
const fromActivity = (row) => {
  if (["customer_note"].includes(row.entity.type)) return [];
  const isPayment = row.entity.type === "booking" && (row.changedFields || []).includes("paymentStatus");
  const link = ["booking", "wedding_booking"].includes(row.entity.type) ? { kind: row.entity.type, id: row.entity.id } : null;
  const who = row.actor && row.actor.name ? row.actor.name : row.actor && row.actor.type;
  if (isPayment) return [entry("payment", "payment_status_changed", row.at, `${row.before && row.before.paymentStatus} -> ${row.after && row.after.paymentStatus}`, link, { by: who })];
  return [entry("change", `${row.entity.type}_${row.action}`, row.at, (row.changedFields || []).join(", "), link, { by: who })];
};

const bounded = (field, before) => (before ? { [field]: { $lt: before } } : {});

// What to read for each type: the query, the date field and how to turn a row into lines.
const SOURCES = [
  { types: ["message"], load: (hotel, pattern, before, limit) => Chat.find({ restaurantId: hotel, customerPhone: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromChat },
  { types: ["booking", "payment", "visit"], load: (hotel, pattern, before, limit) => Booking.find({ restaurantId: hotel, customerPhone: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromBooking },
  { types: ["booking", "payment"], load: (hotel, pattern, before, limit) => WeddingBooking.find({ restaurantId: hotel, customerPhone: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromEventBooking },
  { types: ["handoff"], load: (hotel, pattern, before, limit) => AgentRequest.find({ restaurantId: hotel, phoneKey: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromHandoff },
  { types: ["reminder"], load: (hotel, pattern, before, limit) => Reminder.find({ restaurantId: hotel, fromNumber: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromReminder },
  { types: ["note"], load: (hotel, pattern, before, limit) => CustomerNote.find({ restaurantId: hotel, phone: pattern, ...bounded("at", before) }).sort({ at: -1 }).limit(limit).lean(), map: fromNote },
  { types: ["error"], load: (hotel, pattern, before, limit) => ErrorEvent.find({ restaurantId: hotel, customerPhone: pattern, ...bounded("createdAt", before) }).sort({ createdAt: -1 }).limit(limit).lean(), map: fromError },
  { types: ["payment", "change"], load: (hotel, pattern, before, limit) => ActivityEvent.find({ restaurantId: hotel, customerPhone: pattern, ...bounded("at", before) }).sort({ at: -1 }).limit(limit).lean(), map: fromActivity },
  { types: ["error"], load: (hotel, pattern, before, limit) => BroadcastRecipient.find({ restaurantId: hotel, phone: pattern, status: { $in: ["failed", "partial"] }, ...bounded("processedAt", before) }).sort({ processedAt: -1 }).limit(limit).lean(), map: fromBroadcast },
];

const parseTypes = (value) => {
  if (!value) return TYPES;
  const asked = (Array.isArray(value) ? value : String(value).split(",")).map((item) => item.trim()).filter(Boolean);
  const unknown = asked.filter((item) => !TYPES.includes(item));
  if (unknown.length) throw new AppError("VALIDATION_FAILED", { message: `Unknown types: ${unknown.join(", ")}.` });
  return asked;
};

const getTimeline = async (restaurantId, phoneValue, { types, before, limit } = {}) => {
  const digits = normalizePhone(phoneValue);
  if (digits.length < 7) throw new AppError("VALIDATION_FAILED", { message: "A valid phone number is required." });
  const wanted = new Set(parseTypes(types));
  const cap = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(limit, 10) || DEFAULT_LIMIT));
  const start = before ? new Date(before) : null;
  if (start && Number.isNaN(start.getTime())) throw new AppError("VALIDATION_FAILED", { message: "before is not a date." });
  const pattern = phonePattern(digits);
  // Activity events keep the number as digits only; match it exactly.
  const lists = await Promise.all(SOURCES.filter((source) => source.types.some((type) => wanted.has(type)))
    .map(async (source) => {
      const rows = await source.load(restaurantId, source === SOURCES[7] ? digits : pattern, start, cap);
      return rows.flatMap(source.map);
    }));
  const lines = lists.flat().filter((line) => wanted.has(line.type) && (!start || line.at < start)).sort((a, b) => b.at - a.at).slice(0, cap);
  return { data: lines, nextBefore: lines.length === cap ? lines[lines.length - 1].at : null };
};

module.exports = { getTimeline, phonePattern, TYPES, fromChat, fromBooking, fromEventBooking, fromHandoff, fromReminder, fromNote, fromError, fromActivity, fromBroadcast };
