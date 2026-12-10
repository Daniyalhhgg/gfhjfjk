const test = require("node:test");
const assert = require("node:assert/strict");

const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const Chat = require("../models/Chat");
const Category = require("../models/Category");
const Setting = require("../models/Setting");
const catalog = require("../metrics/catalog");
const metrics = require("../services/dashboardMetrics");

const chain = (rows) => ({ select: () => ({ lean: async () => rows }) });
const standardRow = (status, category, source, count, revenue, guests, phones) => ({ _id: { status, category, package: "Hi-Tea Buffet", source }, count, revenue, guests, guestBookings: count, phones });
const eventRow = (status, type, source, count, revenue, guests, phones) => ({ _id: { status, type, source }, count, revenue, guests, guestBookings: count, phones });

const installFixture = ({ standard, events, chats = 0, minBase = null }) => {
  const seen = { pipelines: [] };
  Booking.aggregate = async (pipeline) => { seen.pipelines.push({ model: "booking", pipeline }); return standard; };
  WeddingBooking.aggregate = async (pipeline) => { seen.pipelines.push({ model: "event", pipeline }); return events; };
  Chat.countDocuments = async (filter) => { seen.chatFilter = filter; return chats; };
  Category.find = () => chain([{ name: "Wedding Hall", template: "wedding" }, { name: "Corporate Hall", template: "corporate" }]);
  Setting.findOne = () => chain(minBase ? { dashboard: { minComparisonBase: minBase } } : null);
  return seen;
};

const STANDARD = [
  standardRow("confirmed", "Hi-Tea", "whatsapp-bot", 10, 100000, 40, ["1", "2", "3"]),
  standardRow("pending", "Hi-Tea", "whatsapp-bot", 5, 50000, 20, ["3", "4"]),
  standardRow("cancelled", "Dinner", "phone", 2, 0, 6, ["5"]),
  standardRow("no-show", "Dinner", "in-person", 1, 0, 2, ["6"]),
];
const EVENTS = [
  eventRow("confirmed", "wedding", "whatsapp", 3, 900000, 600, ["7", "8"]),
  eventRow("pending_payment_verification", "corporate", "crm", 2, 200000, 100, ["9"]),
];

test("the event status rule in MongoDB gives the same answer as the JavaScript rule", () => {
  const expression = metrics.eventStatusExpression().$switch;
  const evaluate = (doc) => {
    const test = (condition) => {
      if (condition.$eq) { const [field, value] = condition.$eq; return doc[field.slice(1)] === value; }
      return condition.$and.every(test);
    };
    return (expression.branches.find((branch) => test(branch.case)) || { then: expression.default }).then;
  };
  const stages = ["inquiry", "interested", "proposal", "advance_payment", "cs_verification", "confirmed", "finalization", "reminder", "event_setup", "executed", "feedback", "follow_up", "no_booking", "cancelled"];
  ["unpaid", "proof_received", "verified"].forEach((paymentStatus) => stages.forEach((stage) => {
    assert.equal(evaluate({ stage, paymentStatus }), catalog.eventStatus(stage, paymentStatus), `${stage}/${paymentStatus}`);
  }));
});

test("periods are worked out in the hotel timezone with an equal period before", () => {
  const now = new Date("2026-12-10T22:30:00Z"); // already 11 December in Karachi
  const thirty = metrics.resolvePeriod({ period: "30d" }, "Asia/Karachi", now);
  assert.equal(thirty.to, "2026-12-11");
  assert.equal(thirty.from, "2026-11-12");
  assert.deepEqual(thirty.previous, { from: "2026-10-13", to: "2026-11-11" });
  assert.equal(metrics.resolvePeriod({ period: "today" }, "Asia/Karachi", now).from, "2026-12-11");
  assert.equal(metrics.resolvePeriod({ period: "month" }, "Asia/Karachi", now).from, "2026-12-01");
  assert.equal(metrics.resolvePeriod({ period: "all" }, "Asia/Karachi", now).previous, null);
  const custom = metrics.resolvePeriod({ period: "custom", from: "2026-12-01", to: "2026-12-07" }, "UTC", now);
  assert.equal(custom.days, 7);
  assert.deepEqual(custom.previous, { from: "2026-11-24", to: "2026-11-30" });
  assert.throws(() => metrics.resolvePeriod({ period: "custom", from: "2026-12-09", to: "2026-12-01" }, "UTC", now), (e) => e.code === "VALIDATION_FAILED");
  assert.throws(() => metrics.resolvePeriod({ period: "custom", from: "bad", to: "2026-12-01" }, "UTC", now), (e) => e.code === "VALIDATION_FAILED");
  assert.throws(() => metrics.resolvePeriod({ period: "yesterday" }, "UTC", now), (e) => e.code === "VALIDATION_FAILED");
});

test("a day starts at the right instant in the hotel timezone", () => {
  assert.equal(metrics.zonedDayStart("2026-12-11", "Asia/Karachi").toISOString(), "2026-12-10T19:00:00.000Z");
  assert.equal(metrics.zonedDayStart("2026-12-11", "UTC").toISOString(), "2026-12-11T00:00:00.000Z");
});

test("standard and event bookings are counted together and every breakdown adds up to the total", async () => {
  installFixture({ standard: STANDARD, events: EVENTS, chats: 40 });
  const result = await metrics.getMetrics("hotel-1", { period: "all" });
  const total = result.metrics["bookings.total"].value;
  assert.equal(total, 23);
  assert.equal(Object.values(result.byStatus).reduce((a, b) => a + b, 0), total);
  assert.equal(Object.values(result.byService).reduce((a, b) => a + b, 0), total);
  assert.equal(Object.values(result.bySource).reduce((a, b) => a + b, 0), total);
  assert.equal(catalog.STATUSES.reduce((sum, status) => sum + result.metrics[`bookings.${status}`].value, 0), total);
  assert.equal(result.byStatus.no_show, 1);
  assert.equal(result.byService["Wedding Hall"], 3);
  assert.equal(result.bySource.staff, 3);
  assert.equal(result.metrics["revenue.confirmed"].value, 1000000);
  assert.equal(result.metrics["customers.unique"].value, 9);
  assert.equal(result.metrics["chats.inbound"].value, 40);
  assert.equal(result.metrics.conversion_rate.value, 56.5);
  assert.equal(result.metrics.cancel_rate.value, 8.7);
  assert.equal(result.metrics["revenue.average"].value, 76923);
  assert.equal(result.comparison, null);
});

test("filters apply to every number, but not to chat messages", async () => {
  installFixture({ standard: STANDARD, events: EVENTS, chats: 40 });
  const bySource = await metrics.getMetrics("hotel-1", { period: "all", source: "phone" });
  assert.equal(bySource.metrics["bookings.total"].value, 2);
  assert.equal(bySource.metrics["bookings.cancelled"].value, 2);
  assert.equal(bySource.metrics["chats.inbound"].value, 40);
  const byService = await metrics.getMetrics("hotel-1", { period: "all", services: "Wedding Hall,Corporate Hall" });
  assert.equal(byService.metrics["bookings.total"].value, 5);
  const byStatus = await metrics.getMetrics("hotel-1", { period: "all", status: ["confirmed", "no_show"] });
  assert.equal(byStatus.metrics["bookings.total"].value, 14);
  await assert.rejects(metrics.getMetrics("hotel-1", { status: "done" }), (e) => e.code === "VALIDATION_FAILED");
  await assert.rejects(metrics.getMetrics("hotel-1", { source: "email" }), (e) => e.code === "VALIDATION_FAILED");
  await assert.rejects(metrics.getMetrics("hotel-1", { dateBasis: "paid" }), (e) => e.code === "VALIDATION_FAILED");
});

test("the date basis changes which day field is grouped, and all time adds no day match", async () => {
  const seen = installFixture({ standard: [], events: [] });
  await metrics.getMetrics("hotel-1", { period: "30d", dateBasis: "event" });
  const standardStage = seen.pipelines.find((entry) => entry.model === "booking").pipeline;
  assert.equal(standardStage[0].$match.restaurantId, "hotel-1");
  assert.equal(standardStage[1].$addFields._day.$dateToString.date, "$bookingDate");
  const eventStage = seen.pipelines.find((entry) => entry.model === "event").pipeline;
  assert.ok(eventStage[1].$addFields._day.$let);
  const created = installFixture({ standard: [], events: [] });
  await metrics.getMetrics("hotel-1", { period: "7d" });
  assert.equal(created.pipelines[0].pipeline[1].$addFields._day.$dateToString.date, "$createdAt");
  const all = installFixture({ standard: [], events: [] });
  await metrics.getMetrics("hotel-1", { period: "all" });
  assert.equal(all.pipelines[0].pipeline.filter((stage) => stage.$match).length, 1);
  assert.equal(all.chatFilter.createdAt, undefined);
});

test("a small earlier value gives the plain change, not a percentage", () => {
  assert.deepEqual(metrics.compare(3, 0, { kind: "count", minBase: 5 }), { mode: "absolute", delta: 3, previous: 0 });
  assert.deepEqual(metrics.compare(12, 10, { kind: "count", minBase: 5 }), { mode: "percent", delta: 2, percent: 20, previous: 10 });
  assert.deepEqual(metrics.compare(3, 0, { kind: "rate", minBase: 5 }), { mode: "points", delta: 3, previous: 0 });
  assert.equal(metrics.compare(3, null, { kind: "count", minBase: 5 }), null);
});

test("cancel rate from zero to three shows +3 points and uses the configured minimum base", async () => {
  let call = 0;
  Booking.aggregate = async () => { call += 1; return call === 1 ? [standardRow("cancelled", "Dinner", "phone", 3, 0, 6, ["1"]), standardRow("confirmed", "Dinner", "phone", 97, 1000, 100, ["2"])] : [standardRow("confirmed", "Dinner", "phone", 2, 100, 4, ["3"])]; };
  WeddingBooking.aggregate = async () => [];
  Chat.countDocuments = async () => 0;
  Category.find = () => chain([]);
  Setting.findOne = () => chain({ dashboard: { minComparisonBase: 2 } });
  const result = await metrics.getMetrics("hotel-1", { period: "7d" });
  assert.equal(result.minComparisonBase, 2);
  assert.equal(result.metrics.cancel_rate.change.mode, "points");
  assert.equal(result.metrics.cancel_rate.change.delta, 3);
  assert.equal(result.metrics["bookings.cancelled"].change.mode, "absolute");
  assert.equal(result.metrics["bookings.total"].change.mode, "percent");
  assert.equal(result.comparison.label, "previous 7 days");
  assert.equal(result.metrics["bookings.total"].definition.length > 10, true);
});
