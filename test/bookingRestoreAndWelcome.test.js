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
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const Chat = require("../models/Chat");
const Reminder = require("../models/Reminder");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const waClient = require("../services/whatsappClient");
const dashboard = require("../services/dashboardNotificationService");

// Stand-ins so no database or WhatsApp call is needed. They must be in place before the controllers are loaded.
Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" } }) }) });
MessageTemplate.find = () => ({ lean: async () => [] });
Reminder.find = async () => [];
dashboard.publishDashboardNotification = async () => null;
waClient.sendText = async () => {};
Chat.create = async (row) => ({ ...row, _id: "chat1", createdAt: new Date() });
const bookingController = require("../controllers/bookingController");
const weddingController = require("../controllers/weddingController");
const { welcomeBlock } = require("../services/promptContext");
const { statusToRestore, stageToRestore } = require("../services/bookingRestore");

const HOTEL = "64b7f0f2a1b2c3d4e5f60001";
const ID = "64b7f0f2a1b2c3d4e5f60718";
const fakeResponse = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};
const staffRequest = (body = {}) => ({ params: { id: ID }, body, admin: { _id: "64b7f0f2a1b2c3d4e5f60002", name: "Super Admin", restaurantId: HOTEL }, app: { get: () => null } });
const HOURS = 60 * 60 * 1000;

// ---------- welcome on a new conversation ----------
test("a customer with no recent chat gets the welcome with the agent's and hotel's names in every language", async () => {
  const block = await welcomeBlock(HOTEL, "923001234567", { agentName: "Ayesha", hotelName: "Grand Hotel", lastChat: async () => null });
  assert.match(block, /<new_conversation>/);
  assert.match(block, /English:\nAssalam-o-Alaikum! 👋\nWelcome to \*Grand Hotel\*\. I am \*Ayesha\*/);
  assert.match(block, /Roman Urdu:[\s\S]*Main \*Ayesha\* hoon/);
  assert.match(block, /Urdu:[\s\S]*میں \*Ayesha\* ہوں/);
  assert.match(block, /1️⃣[\s\S]*2️⃣[\s\S]*3️⃣[\s\S]*4️⃣/);
});

test("the welcome is sent only when the conversation is new", async () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const recent = await welcomeBlock(HOTEL, "923001234567", { agentName: "Ayesha", hotelName: "Grand Hotel", now, lastChat: async () => ({ createdAt: new Date(now - 2 * HOURS) }) });
  assert.equal(recent, "");
  const old = await welcomeBlock(HOTEL, "923001234567", { agentName: "Ayesha", hotelName: "Grand Hotel", now, lastChat: async () => ({ createdAt: new Date(now - 30 * HOURS) }) });
  assert.match(old, /<new_conversation>/);
});

test("switching the welcome template off stops the welcome", async () => {
  const off = async () => { const error = new Error("missing"); error.code = "TEMPLATE_MISSING"; throw error; };
  assert.equal(await welcomeBlock(HOTEL, "923001234567", { lastChat: async () => null, render: off }), "");
});

// ---------- restoring a cancelled booking ----------
test("a cancelled booking goes back to the status it had; an older one goes back to pending", () => {
  assert.equal(statusToRestore({ statusBeforeCancellation: "confirmed" }), "confirmed");
  assert.equal(statusToRestore({ statusBeforeCancellation: "" }), "pending");
  assert.equal(statusToRestore({ statusBeforeCancellation: "cancelled" }), "pending");
  const history = ["inquiry", "proposal", "advance_payment", "no_booking"].map((stage) => ({ stage }));
  assert.equal(stageToRestore({ stageHistory: history }), "advance_payment");
  assert.equal(stageToRestore({ stageHistory: [{ stage: "no_booking" }] }), "inquiry");
});

const pastBooking = (fields) => ({
  _id: ID, restaurantId: HOTEL, customerPhone: "923001234567", customerName: "Test Guest", customerLanguage: "en",
  package: "Hi-Tea Buffet", bookingDate: new Date("2020-01-10T00:00:00Z"), bookingTime: "17:00",
  cancellationMessageStatus: "not_sent", save: async () => {}, toObject() { return { ...this }; }, ...fields,
});

test("staff cancel then restore brings a booking back to its stage and payment status", async () => {
  const booking = pastBooking({ status: "pending_payment_verification", paymentStatus: "proof_received" });
  Booking.findOne = async () => booking;
  await bookingController.updateBookingStatus(staffRequest({ status: "cancelled", remarks: "Duplicate booking" }), fakeResponse());
  assert.equal(booking.status, "cancelled");
  assert.equal(booking.paymentStatus, "rejected");

  const res = fakeResponse();
  await bookingController.restoreBooking(staffRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(booking.status, "pending_payment_verification");
  assert.equal(booking.paymentStatus, "proof_received");
  assert.equal(booking.paymentDeclineReason, "");
  assert.equal(booking.cancellationReason, "");
});

test("only a cancelled booking can be restored", async () => {
  Booking.findOne = async () => pastBooking({ status: "confirmed" });
  const res = fakeResponse();
  await bookingController.restoreBooking(staffRequest(), res);
  assert.equal(res.statusCode, 409);
});

test("a cancelled wedding booking goes back to the stage it was at", async () => {
  const booking = {
    _id: ID, restaurantId: HOTEL, bookingType: "wedding", stage: "no_booking", cancellationReason: "Changed plans",
    stageHistory: ["inquiry", "proposal", "no_booking"].map((stage) => ({ stage })),
    save: async () => {},
  };
  booking.stageHistory.push = Array.prototype.push;
  WeddingBooking.findOne = async () => booking;
  WeddingBooking.findById = () => ({ populate: async () => booking });
  const res = fakeResponse();
  await weddingController.restoreBooking(staffRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(booking.stage, "proposal");
  assert.equal(booking.stageHistory.at(-1).note, "Restored after cancellation.");
});

test("a booking cancelled before restore existed gets its payment back from its own data", async () => {
  const withProof = pastBooking({ status: "cancelled", paymentStatus: "rejected", cancellationReason: "Duplicate booking", paymentDeclineReason: "Duplicate booking", paymentScreenshotUrl: "https://example.com/proof.jpg", advancePercent: 20 });
  Booking.findOne = async () => withProof;
  await bookingController.restoreBooking(staffRequest(), fakeResponse());
  assert.equal(withProof.status, "pending_payment_verification");
  assert.equal(withProof.paymentStatus, "proof_received");
  assert.equal(withProof.paymentDeclineReason, "");

  const noProof = pastBooking({ status: "cancelled", paymentStatus: "rejected", cancellationReason: "Duplicate booking", paymentDeclineReason: "Duplicate booking", advancePercent: 20 });
  Booking.findOne = async () => noProof;
  await bookingController.restoreBooking(staffRequest(), fakeResponse());
  assert.equal(noProof.status, "pending");
  assert.equal(noProof.paymentStatus, "unpaid");

  // A payment staff rejected for another reason stays rejected.
  const rejectedByStaff = pastBooking({ status: "cancelled", paymentStatus: "rejected", cancellationReason: "Duplicate booking", paymentDeclineReason: "Wrong amount", advancePercent: 20 });
  Booking.findOne = async () => rejectedByStaff;
  await bookingController.restoreBooking(staffRequest(), fakeResponse());
  assert.equal(rejectedByStaff.paymentStatus, "rejected");
});

test("a confirmed booking that was cancelled comes back confirmed", async () => {
  const booking = pastBooking({ status: "confirmed", paymentStatus: "advance_received" });
  Booking.findOne = async () => booking;
  await bookingController.updateBookingStatus(staffRequest({ status: "cancelled", remarks: "Customer changed plans" }), fakeResponse());
  assert.equal(booking.status, "cancelled");
  assert.equal(booking.paymentStatus, "advance_received");
  const res = fakeResponse();
  await bookingController.restoreBooking(staffRequest(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.paymentStatus, "advance_received");
});
