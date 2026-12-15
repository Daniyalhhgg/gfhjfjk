const test = require("node:test");
const assert = require("node:assert/strict");
const { buildBrief } = require("../services/customerBrief");
const controller = require("../controllers/botDraftController");
const botRoutes = require("../routes/botTextRoutes");

const HOTEL = "hotel-test";
const PHONE = "923001234567";
const chain = (rows) => ({ select: () => chain(rows), sort: () => chain(rows), limit: () => chain(rows), lean: async () => rows });
const models = (overrides = {}) => ({
  Chat: { find: () => chain([]) },
  Booking: { find: () => chain([]) },
  WeddingBooking: { find: () => chain([]) },
  Reminder: { find: () => chain([]) },
  AgentRequest: { find: () => chain([]) },
  CustomerProfile: { findOne: () => ({ lean: async () => null }) },
  CustomerNote: { find: () => chain([]) },
  CustomerLanguage: { findOne: () => ({ lean: async () => null }) },
  ...overrides,
});

test("a promise staff wrote in human mode is in the recent conversation", async () => {
  const chats = [
    { sender: "bot", customerMessage: "hi", botReply: "Welcome", createdAt: new Date("2026-12-10T10:00:00Z") },
    { sender: "admin", customerMessage: "", botReply: "We will keep the corner table for you", createdAt: new Date("2026-12-10T11:00:00Z") },
  ].reverse(); // the query returns newest first
  const brief = await buildBrief(HOTEL, PHONE, models({ Chat: { find: () => chain(chats) } }));
  assert.deepEqual(brief.recentConversation.map((line) => line.from), ["customer", "bot", "staff"]);
  assert.match(brief.recentConversation[2].text, /corner table/);
});

test("open bookings, payment state, deadline and visits are reported; closed bookings are not open", async () => {
  const standard = [
    { _id: "b1", bookingCategory: "Hi-Tea", status: "pending", paymentStatus: "unpaid", numberOfPersons: 7, totalAmount: 15995, advanceAmount: 3000, paymentDeadlineAt: new Date("2026-12-12T10:00:00Z"), customerName: "Sara" },
    { _id: "b2", bookingCategory: "Hi-Tea", status: "completed", paymentStatus: "paid" },
    { _id: "b3", bookingCategory: "Hi-Tea", status: "cancelled", paymentStatus: "unpaid" },
  ];
  const brief = await buildBrief(HOTEL, PHONE, models({ Booking: { find: () => chain(standard) } }));
  assert.equal(brief.openBookings.length, 1);
  assert.equal(brief.openBookings[0].paymentDeadlineAt.toISOString(), "2026-12-12T10:00:00.000Z");
  assert.equal(brief.awaitingPayment.length, 1);
  assert.equal(brief.profile.visits, 1);
  assert.equal(brief.profile.name, "Sara");
});

test("notes marked for the bot, reminders, language and cautions come through", async () => {
  const brief = await buildBrief(HOTEL, PHONE, models({
    Booking: { find: () => chain([{ _id: "b1", status: "pending", paymentStatus: "payment_declined", paymentDeclineReason: "Wrong amount" }]) },
    CustomerNote: { find: (query) => { assert.equal(query.visibility, "bot"); return chain([{ text: "Prefers the window seat", at: new Date() }]); } },
    Reminder: { find: (query) => { assert.equal(query.status, "pending"); return chain([{ reason: "payment_pending", reminderDate: "2026-12-12", reminderTime: "10:00" }]); } },
    AgentRequest: { find: () => chain([{ status: "open" }]) },
    CustomerLanguage: { findOne: () => ({ lean: async () => ({ language: "roman" }) }) },
    CustomerProfile: { findOne: () => ({ lean: async () => ({ displayName: "Sara", preferences: { diet: "vegetarian" }, tags: ["vip"], doNotContact: false }) }) },
  }));
  assert.equal(brief.profile.language, "roman");
  assert.equal(brief.staffNotes[0].text, "Prefers the window seat");
  assert.equal(brief.pendingReminders.length, 1);
  assert.deepEqual(brief.cautions.map((item) => item.code).sort(), ["advance_refused", "human_handling"]);
});

test("an event booking shows its quotation total and a finished event is not open", async () => {
  const events = [
    { _id: "w1", bookingType: "wedding", stage: "proposal", paymentStatus: "unpaid", quotation: { total: 450000, advanceRequired: 90000, guests: 150 }, answers: { weddingDate: "2027-02-14" } },
    { _id: "w2", bookingType: "corporate", stage: "no_booking", paymentStatus: "unpaid" },
    { _id: "w3", bookingType: "wedding", stage: "executed", paymentStatus: "paid" },
  ];
  const brief = await buildBrief(HOTEL, PHONE, models({ WeddingBooking: { find: () => chain(events) } }));
  assert.equal(brief.openBookings.length, 1);
  assert.equal(brief.openBookings[0].totalAmount, 450000);
  assert.equal(brief.openBookings[0].advanceAmount, 90000);
  assert.equal(brief.openBookings[0].guests, 150);
  assert.equal(brief.openBookings[0].date, "2027-02-14");
  assert.equal(brief.awaitingPayment.length, 1);
});

test("a short or missing phone is refused", async () => {
  await assert.rejects(() => buildBrief(HOTEL, "12", models()), (error) => error.code === "VALIDATION_FAILED");
});

test("the endpoint is bot-only and returns the brief", async () => {
  const layer = botRoutes.stack.find((item) => item.route && item.route.path === "/bot/customer-brief");
  assert.ok(layer, "route exists");
  assert.equal(layer.route.methods.get, true);
  assert.equal(layer.route.stack[0].name, "botAuth");
  assert.equal(typeof controller.customerBrief, "function");
});

test("a cancelled or finished booking is not a refused-advance warning", async () => {
  const brief = await buildBrief(HOTEL, PHONE, models({
    Booking: { find: () => chain([
      { _id: "b1", status: "cancelled", paymentStatus: "rejected", paymentDeclineReason: "Duplicate booking" },
      { _id: "b2", status: "completed", paymentStatus: "payment_declined", paymentDeclineReason: "Old reason" },
    ]) },
  }));
  assert.deepEqual(brief.cautions.map((item) => item.code), []);
});
