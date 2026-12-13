const test = require("node:test");
const Module = require("node:module");

// The booking controller loads the reminder queue, which opens a Redis connection. A stand-in keeps the test from hanging.
const reminderQueuePath = require.resolve("../services/reminderQueue");
const mockedReminderQueue = new Module(reminderQueuePath);
mockedReminderQueue.filename = reminderQueuePath;
mockedReminderQueue.loaded = true;
mockedReminderQueue.exports = { scheduleJob: async () => {}, cancelJob: async () => {} };
require.cache[reminderQueuePath] = mockedReminderQueue;

const assert = require("node:assert/strict");
const Setting = require("../models/Setting");
const Booking = require("../models/Booking");
const Chat = require("../models/Chat");
const AgentRequest = require("../models/AgentRequest");
const Reminder = require("../models/Reminder");
const ErrorEvent = require("../models/ErrorEvent");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const ActivityEvent = require("../models/ActivityEvent");
const WeddingBooking = require("../models/WeddingBooking");
const CustomerNote = require("../models/CustomerNote");
const reasons = require("../services/cancellationReasons");
const timeline = require("../services/customerTimeline");
const BookingDraft = require("../models/BookingDraft");
const reports = require("../services/reports");
const reportRoutes = require("../routes/reportRoutes");
const customerRoutes = require("../routes/customerProfileRoutes");
const bookingController = require("../controllers/bookingController");
const defaults = require("../seeds/data/cancellation-reasons.json");

const HOTEL = "hotel-test";

// ---------- P5.4 cancellation reasons ----------
test("a cancellation reason must be real text", () => {
  for (const bad of ["d", "....", "ok", "   ", "12345", "", undefined]) assert.throws(() => reasons.validateReason(bad), (error) => error.code === "CANCELLATION_REASON_INVALID", String(bad));
  assert.throws(() => reasons.validateReason("x".repeat(501)), (error) => error.code === "CANCELLATION_REASON_INVALID");
  assert.equal(reasons.validateReason("  Customer asked to cancel  "), "Customer asked to cancel");
  assert.ok(reasons.validateReason("مہمان نہیں آئے"), "Urdu text counts");
});

test("every starting reason passes the same rule", () => {
  for (const reason of defaults.reasons) assert.equal(reasons.validateReason(reason), reason);
});

test("the list is the hotel's own once saved, the starting list before that", async () => {
  Setting.findOne = () => ({ select: () => ({ lean: async () => null }) });
  assert.deepEqual(await reasons.getReasons(HOTEL), defaults.reasons);
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ cancellationReasons: ["Guest is unwell"] }) }) });
  assert.deepEqual(await reasons.getReasons(HOTEL), ["Guest is unwell"]);
});

test("saving the list checks every reason and removes repeats", async () => {
  let saved;
  Setting.findOneAndUpdate = async (filter, update) => { saved = update.$set.cancellationReasons; };
  assert.deepEqual(await reasons.saveReasons(HOTEL, ["Guest is unwell", " Guest is unwell ", "Weather warning"]), ["Guest is unwell", "Weather warning"]);
  assert.deepEqual(saved, ["Guest is unwell", "Weather warning"]);
  await assert.rejects(reasons.saveReasons(HOTEL, []), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(reasons.saveReasons(HOTEL, ["fine reason", "d"]), (error) => error.code === "CANCELLATION_REASON_INVALID");
});

test("cancelling with a poor reason is refused before anything is saved", async () => {
  let saved = false;
  Booking.findOne = async () => ({ status: "pending", save: async () => { saved = true; } });
  let sent;
  const res = { status(code) { this.code = code; return this; }, json(body) { sent = { code: this.code, body }; return this; } };
  await bookingController.updateBookingStatus({ params: { id: "64b7f0f2a1b2c3d4e5f60718" }, body: { status: "cancelled", remarks: "d" }, admin: { restaurantId: HOTEL } }, res);
  assert.equal(sent.code, 400);
  assert.equal(sent.body.code, "CANCELLATION_REASON_INVALID");
  assert.equal(saved, false);
});

test("a booking remembers who cancelled it, why, and when its status last changed", async () => {
  const paths = Booking.schema.paths;
  for (const path of ["cancelledBy.type", "cancelledBy.name", "cancellationReason", "statusChangedAt"]) assert.ok(paths[path], path);
  const booking = new Booking({ restaurantId: HOTEL, customerPhone: "923001234567", customerName: "A", package: "Hi-Tea Buffet" });
  await Booking.schema.s.hooks.execPre("save", booking, []);
  assert.ok(booking.statusChangedAt instanceof Date);
});

// ---------- P5.3 customer timeline ----------
const at = (minutes) => new Date(Date.UTC(2026, 11, 10, 12, minutes));
const finder = (rows) => () => ({ sort: () => ({ limit: () => ({ lean: async () => rows }) }) });

const stubTimelineData = () => {
  Chat.find = finder([{ sender: "customer", messageType: "text", customerMessage: "Hi tea booking for 8", createdAt: at(1) }, { sender: "bot", botReply: "Sure, which date?", createdAt: at(2) }]);
  Booking.find = finder([{ _id: "b1", package: "Hi-Tea Buffet", numberOfPersons: 8, status: "pending", bookingSource: "whatsapp-bot", createdAt: at(10), paymentVerifiedAt: at(30), advanceAmount: 3000 }]);
  WeddingBooking.find = finder([]);
  AgentRequest.find = finder([{ _id: "h1", reason: "human_requested", keyword: "agent", lastMessage: "I want a person", createdAt: at(20), resolvedAt: at(25) }]);
  Reminder.find = finder([{ _id: "r1", reason: "payment_pending", reminderDate: "2026-12-12", reminderTime: "10:00 AM", status: "pending", createdAt: at(15) }]);
  CustomerNote.find = finder([{ text: "Prefers a quiet table", visibility: "bot", author: { name: "Sara" }, at: at(40) }]);
  BroadcastRecipient.find = finder([]);
  BookingDraft.find = finder([]);
  ErrorEvent.find = finder([{ code: "WA_SEND_FAILED", refId: "abc", detail: "timeout", createdAt: at(50) }]);
  ActivityEvent.find = finder([
    { entity: { type: "booking", id: "b1" }, action: "status_changed", changedFields: ["status"], before: { status: "pending" }, after: { status: "confirmed" }, actor: { type: "staff", name: "Sara" }, at: at(35) },
    { entity: { type: "booking", id: "b1" }, action: "updated", changedFields: ["paymentStatus"], before: { paymentStatus: "unpaid" }, after: { paymentStatus: "advance_received" }, actor: { type: "staff", name: "Sara" }, at: at(29) },
    { entity: { type: "customer_note", id: "n1" }, action: "created", changedFields: [], at: at(40) },
  ]);
};

test("the timeline shows a booking, a payment and a handoff in time order, newest first", async () => {
  stubTimelineData();
  const { data } = await timeline.getTimeline(HOTEL, "+92 300 1234567");
  const events = data.map((line) => line.event);
  assert.ok(events.includes("booking_created") && events.includes("payment_verified") && events.includes("handoff_requested"));
  assert.deepEqual(data.map((line) => line.at.getTime()), [...data.map((line) => line.at.getTime())].sort((a, b) => b - a));
  assert.ok(events.indexOf("handoff_requested") < events.indexOf("booking_created"), "handoff (minute 20) is newer than booking (minute 10)");
  assert.ok(!data.some((line) => line.summary.includes("customer_note")), "note changes are not repeated as activity");
});

test("the timeline can be filtered by type", async () => {
  stubTimelineData();
  const { data } = await timeline.getTimeline(HOTEL, "923001234567", { types: "handoff,note" });
  assert.deepEqual([...new Set(data.map((line) => line.type))].sort(), ["handoff", "note"]);
  await assert.rejects(timeline.getTimeline(HOTEL, "923001234567", { types: "bogus" }), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(timeline.getTimeline(HOTEL, "12"), (error) => error.code === "VALIDATION_FAILED");
});

test("the timeline pages with a limit and a before date", async () => {
  stubTimelineData();
  const first = await timeline.getTimeline(HOTEL, "923001234567", { limit: 3 });
  assert.equal(first.data.length, 3);
  assert.ok(first.nextBefore);
  const next = await timeline.getTimeline(HOTEL, "923001234567", { limit: 50, before: first.nextBefore });
  assert.ok(next.data.every((line) => line.at < first.nextBefore));
});

test("phone formats with spaces and a plus match the same customer", () => {
  const pattern = timeline.phonePattern("923001234567");
  for (const stored of ["923001234567", "+92 300 1234567", "+92-300-1234567"]) assert.ok(pattern.test(stored), stored);
  assert.ok(!pattern.test("923001234568"));
});

test("the timeline route is read only and protected", () => {
  const route = customerRoutes.stack.find((layer) => layer.route && layer.route.path === "/:phone/timeline");
  assert.deepEqual(Object.keys(route.route.methods), ["get"]);
});

// ---------- P5.5 reports ----------
test("a CSV cell that could run as a formula is made safe, and commas and quotes are escaped", () => {
  assert.equal(reports.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(reports.csvCell("+92300"), "'+92300");
  assert.equal(reports.csvCell("Hi, \"tea\""), '"Hi, ""tea"""');
  assert.equal(reports.csvCell(null), "");
  assert.equal(reports.toCsv([{ key: "a", label: "A" }, { key: "b", label: "B" }], [{ a: 1, b: "x,y" }]), 'A,B\r\n1,"x,y"');
});

test("the report period defaults to 30 days and has limits", () => {
  const { start, end } = reports.rangeOf({});
  assert.ok(Math.round((end - start) / 86400000) === 30);
  assert.throws(() => reports.rangeOf({ from: "2026-12-10", to: "2026-12-01" }), (error) => error.code === "VALIDATION_FAILED");
  assert.throws(() => reports.rangeOf({ from: "2024-01-01", to: "2026-12-01" }), (error) => error.code === "VALIDATION_FAILED");
});

test("every report has a definition and columns, and an unknown report is not found", async () => {
  const list = reports.listReports();
  assert.deepEqual(list.map((item) => item.key).sort(), ["bookings_by_source", "bot_error_rate", "handoff_reasons", "payments_verified_by_staff", "quotes_without_booking"]);
  for (const item of list) assert.ok(item.definition.length > 20 && item.columns.length >= 3, item.key);
  await assert.rejects(reports.runReport(HOTEL, "nope"), (error) => error.code === "NOT_FOUND");
});

test("handoff reasons are ranked by count", async () => {
  AgentRequest.aggregate = async () => [{ _id: { reason: "human_requested", keyword: "agent" }, count: 9 }, { _id: { reason: "bot_handoff", keyword: "" }, count: 4 }];
  const result = await reports.runReport(HOTEL, "handoff_reasons", {});
  assert.deepEqual(result.rows.map((row) => [row.rank, row.count]), [[1, 9], [2, 4]]);
});

test("bookings by source gives one row per month and source", async () => {
  Booking.aggregate = async (pipeline) => {
    assert.equal(pipeline[1].$group._id.month.$dateToString.timezone.length > 0, true, "the hotel timezone is used");
    return [{ _id: { month: "2026-11", source: "whatsapp-bot" }, count: 12 }, { _id: { month: "2026-11", source: "phone" }, count: 3 }];
  };
  const result = await reports.runReport(HOTEL, "bookings_by_source", {});
  assert.deepEqual(result.rows, [{ month: "2026-11", source: "whatsapp-bot", count: 12 }, { month: "2026-11", source: "phone", count: 3 }]);
});

test("the bot error rate is errors divided by replies per day", async () => {
  ErrorEvent.aggregate = async () => [{ _id: "2026-12-09", total: 2 }, { _id: "2026-12-10", total: 1 }];
  Chat.aggregate = async () => [{ _id: "2026-12-09", total: 40 }];
  const result = await reports.runReport(HOTEL, "bot_error_rate", {});
  assert.deepEqual(result.rows, [
    { day: "2026-12-09", errors: 2, replies: 40, ratePercent: 5 },
    { day: "2026-12-10", errors: 1, replies: 0, ratePercent: null },
  ]);
});

test("the report routes are read only", () => {
  const methods = reportRoutes.stack.filter((layer) => layer.route).flatMap((layer) => Object.keys(layer.route.methods));
  assert.deepEqual(methods, ["get", "get"]);
});
