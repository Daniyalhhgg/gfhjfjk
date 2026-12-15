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
const Chat = require("../models/Chat");
const Reminder = require("../models/Reminder");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const waClient = require("../services/whatsappClient");
const dashboard = require("../services/dashboardNotificationService");

// Stand-ins so no database or WhatsApp call is needed. They must be in place before the controller is loaded.
Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" } }) }) });
MessageTemplate.find = () => ({ lean: async () => [] });
Reminder.find = async () => [];
dashboard.publishDashboardNotification = async () => null;
const sent = [];
waClient.sendText = async (to, body) => { sent.push({ to, body }); };
Chat.create = async (row) => ({ ...row, _id: "chat1", createdAt: new Date() });
const bookingController = require("../controllers/bookingController");

const HOTEL = "64b7f0f2a1b2c3d4e5f60001";
const fakeBooking = (fields) => ({
  _id: "64b7f0f2a1b2c3d4e5f60718",
  restaurantId: HOTEL,
  customerPhone: "923001234567",
  customerName: "Test Guest",
  customerLanguage: "en",
  package: "Hi-Tea Buffet",
  paymentStatus: "rejected",
  cancellationMessageStatus: "not_sent",
  save: async () => {},
  ...fields,
});

const cancel = async (booking, remarks = "Duplicate booking") => {
  Booking.findOne = async () => booking;
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  const req = { params: { id: booking._id }, body: { status: "cancelled", remarks }, admin: { _id: "admin1", name: "Super Admin", restaurantId: HOTEL }, app: { get: () => null } };
  await bookingController.updateBookingStatus(req, res);
  return res;
};

test("staff cancelling a booking sends the reason to the customer on WhatsApp", async () => {
  sent.length = 0;
  const booking = fakeBooking({ status: "pending" });
  const res = await cancel(booking);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "923001234567");
  assert.match(sent[0].body, /Duplicate booking/);
  assert.equal(booking.cancellationMessageStatus, "sent");
});

test("a staff cancellation whose message never went out can be sent again", async () => {
  sent.length = 0;
  const stuck = fakeBooking({ status: "cancelled", cancelledBy: { type: "staff" }, cancellationMessageStatus: "not_sent" });
  await cancel(stuck);
  assert.equal(sent.length, 1);
  assert.equal(stuck.cancellationMessageStatus, "sent");

  sent.length = 0;
  const done = fakeBooking({ status: "cancelled", cancelledBy: { type: "staff" }, cancellationMessageStatus: "sent" });
  await cancel(done);
  assert.equal(sent.length, 0, "a message already sent is not sent twice");

  const byCustomer = fakeBooking({ status: "cancelled", cancelledBy: { type: "customer" }, cancellationMessageStatus: "not_sent" });
  await cancel(byCustomer);
  assert.equal(sent.length, 0, "a customer's own cancellation gets no staff message");
});
