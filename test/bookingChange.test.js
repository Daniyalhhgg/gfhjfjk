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
const Menu = require("../models/Menu");
const Chat = require("../models/Chat");
const Reminder = require("../models/Reminder");
const AgentRequest = require("../models/AgentRequest");
const SupportSettings = require("../models/SupportSettings");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const waClient = require("../services/whatsappClient");
const dashboard = require("../services/dashboardNotificationService");

// Stand-ins so no database or WhatsApp call is needed. They must be in place before the controllers are loaded.
Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" } }) }) });
MessageTemplate.find = () => ({ lean: async () => [] });
Reminder.find = async () => [];
dashboard.publishDashboardNotification = async () => null;
const sent = [];
waClient.sendText = async (to, body) => { sent.push({ to, body }); };
const chats = [];
Chat.create = async (row) => { chats.push(row); return { ...row, _id: "chat1", createdAt: new Date() }; };
const bookingController = require("../controllers/bookingController");
const agentController = require("../controllers/agentRequestController");
const { changeLines, recalculatedTotal, statusLabel } = require("../services/bookingChange");

const HOTEL = "64b7f0f2a1b2c3d4e5f60001";
const ID = "64b7f0f2a1b2c3d4e5f60718";
const fakeResponse = () => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
};

// ---------- the new price ----------
test("fewer guests lower the total by the menu price of the guests taken away", () => {
  const booking = { numberOfPersons: 10, totalAmount: 30000, childPolicySnapshot: {} };
  assert.equal(recalculatedTotal({ booking, newPersons: 8, menu: { price: 3000 } }), 24000);
  assert.equal(recalculatedTotal({ booking, newPersons: 12, menu: { price: 3000 } }), 36000);
});

test("the booking's offer and free children stay in the new total", () => {
  const withOffer = { numberOfPersons: 10, totalAmount: 27000, childPolicySnapshot: {}, offerSnapshot: { type: "percent", value: 10, appliesTo: "per_person" } };
  assert.equal(recalculatedTotal({ booking: withOffer, newPersons: 8, menu: { price: 3000 } }), 21600);
  const withChildren = { numberOfPersons: 10, totalAmount: 24000, childPolicySnapshot: { enabled: true, freeChildren: 2 } };
  assert.equal(recalculatedTotal({ booking: withChildren, newPersons: 8, menu: { price: 3000 } }), 18000);
});

test("without a per-person menu price the total is not guessed", () => {
  const booking = { numberOfPersons: 10, totalAmount: 30000, childPolicySnapshot: {} };
  assert.equal(recalculatedTotal({ booking, newPersons: 8, menu: null }), null);
  assert.equal(recalculatedTotal({ booking, newPersons: 10, menu: { price: 3000 } }), null);
});

test("the customer's list shows only what changed", () => {
  const before = { numberOfPersons: 10, totalAmount: 30000, bookingTime: "17:00", bookingDate: new Date("2026-12-16T00:00:00Z") };
  const after = { numberOfPersons: 8, totalAmount: 24000, bookingTime: "17:00", bookingDate: new Date("2026-12-16T00:00:00Z") };
  assert.deepEqual(changeLines(before, after, { money: (value) => `Rs ${value}` }), ["Guests: 10 → 8", "Total bill: Rs 30000 → Rs 24000"]);
  assert.equal(statusLabel("confirmed", "ur"), "کنفرم ✅");
  assert.equal(statusLabel("pending", "roman"), "Pending (abhi confirm nahi hui)");
});

// ---------- staff edit the booking ----------
const savedBooking = (fields = {}) => {
  const data = {
    _id: ID, restaurantId: HOTEL, customerPhone: "923001234567", customerName: "Daniyal", customerLanguage: "en",
    package: "Buffet", bookingCategory: "Buffet", numberOfPersons: 10, bookingDate: new Date("2026-12-16T00:00:00Z"), bookingTime: "",
    totalAmount: 30000, advanceAmount: 6000, advancePercent: 20, status: "confirmed", paymentStatus: "advance_received",
    childPolicySnapshot: { enabled: false }, selectedItems: [], bookingDetails: [], ...fields,
  };
  return { ...data, toObject: () => ({ ...data }) };
};

const editBooking = async (body) => {
  const existing = savedBooking();
  let update = null;
  Booking.findOne = async () => existing;
  Booking.findOneAndUpdate = async (filter, changes) => { update = changes; const after = savedBooking(changes); return after; };
  Menu.findOne = () => ({ select: () => ({ lean: async () => ({ price: 3000 }) }) });
  const res = fakeResponse();
  await bookingController.updateBooking({ params: { id: ID }, body, admin: { _id: "admin1", restaurantId: HOTEL }, app: { get: () => null } }, res);
  return { res, update };
};

test("staff change 10 guests to 8: the price follows and the customer gets the changes with the status", async () => {
  sent.length = 0;
  chats.length = 0;
  const { res, update } = await editBooking({ numberOfPersons: 8, totalAmount: 30000, advanceAmount: 6000 });
  assert.equal(res.statusCode, 200);
  assert.equal(update.totalAmount, 24000);
  assert.equal(update.advanceAmount, 4800);
  assert.equal(res.body.customerNotified, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /updated as you asked/);
  assert.match(sent[0].body, /Guests: 10 → 8/);
  assert.match(sent[0].body, /Total bill: Rs 30,000 → Rs 24,000/);
  assert.match(sent[0].body, /Booking status: \*Confirmed ✅\*/);
  assert.equal(chats[0].source, "booking_update");
});

test("a total typed by staff is kept, and the customer message can be switched off", async () => {
  sent.length = 0;
  const { update, res } = await editBooking({ numberOfPersons: 8, totalAmount: 25000, notifyCustomer: false });
  assert.equal(update.totalAmount, 25000);
  assert.equal(sent.length, 0);
  assert.equal(res.body.customerNotified, false);
});

test("an edit that changes nothing for the customer sends no message", async () => {
  sent.length = 0;
  await editBooking({ csRemarks: "Called the customer" });
  assert.equal(sent.length, 0);
});

// ---------- the customer asks for a change on WhatsApp ----------
test("a change request becomes a 'Booking change' request with the booking for the CS alert, even outside support hours", async () => {
  SupportSettings.findOne = () => ({ lean: async () => ({ supportAvailabilityMode: "unavailable" }) });
  AgentRequest.findOne = () => ({ sort: async () => null });
  let saved;
  AgentRequest.create = async (doc) => { saved = { _id: "req-1", ...doc }; return saved; };
  Booking.findOne = () => ({ sort: async () => savedBooking({ bookingTime: "17:00", status: "pending" }) });
  const res = fakeResponse();
  await agentController.createFromWhatsApp({
    body: { phone: "923001234567", message: "sorry 10 nahi 8 log aayenge", reason: "booking_change", keyword: "Booking change: Guests 10 to 8", language: "roman" },
    restaurantId: HOTEL,
    app: { get: () => null },
  }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(saved.reason, "booking_change");
  assert.equal(res.body.data.type, "change");
  assert.ok(res.body.bookingChange.bookingLines.includes("Guests: 10"));
  assert.ok(res.body.bookingChange.bookingLines.includes(`Booking ID: ${ID}`));
  assert.match(res.body.bookingChange.customerReply, /^Shukriya! 🙏 Aap ki change request/);
});

test("the workflow sends a change request the hand-off way, with the CRM's reply and a booking-change alert", () => {
  const workflow = require("../n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json");
  const nodeText = (name) => JSON.stringify(workflow.nodes.find((node) => node.name === name).parameters);
  assert.match(nodeText("Route the AI answer"), /if \(output\.includes\('\*\*\*BOOKING_CHANGE\*\*\*'\)\) return true;/);
  assert.match(nodeText("Create Human Agent Request in CRM"), /'booking_change'/);
  assert.match(nodeText("Reply: connecting you to a person"), /bookingChange/);
  assert.match(nodeText("Alert CS team on WhatsApp"), /\*Booking change requested\*/);
  assert.match(nodeText("Reply: normal answer"), /BOOKING_CHANGE/);
  const { buildLiveAgentPrompt } = require("../controllers/agentPromptController");
  assert.match(buildLiveAgentPrompt({ content: "", delayMinutes: 1440, livePolicy: "", agents: [] }), /CHANGES TO A SAVED BOOKING[\s\S]*\*\*\*BOOKING_CHANGE\*\*\*/);
});

// ---------- "no, not paid yet" is not a refusal ----------
const KeywordList = require("../models/KeywordList");
test("'Nahi abhi kuch ni kiya' after 'have you paid?' does not mark the advance as refused", async () => {
  KeywordList.find = () => ({ lean: async () => [] });
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" }, bookingPaymentPolicy: { advancePercent: 20 } }) }) });
  let saved = false;
  const booking = { _id: ID, customerPhone: "923001234567", status: "pending", paymentStatus: "unpaid", advancePercent: 20, save: async () => { saved = true; } };
  Booking.find = () => ({ sort: () => ({ limit: async () => [booking] }) });
  Chat.findOne = () => ({ sort: () => ({ select: () => ({ lean: async () => ({ botReply: "Kya aapne payment kar di hai ya abhi karenge?", createdAt: new Date() }) }) }) });
  const res = fakeResponse();
  await bookingController.declineAdvancePayment({ restaurantId: HOTEL, body: { customerPhone: "923001234567", message: "Nahi abhi Kuch ni kiya" }, app: { get: () => null } }, res);
  assert.equal(res.body.data.active, false);
  assert.equal(saved, false);
  assert.equal(booking.paymentStatus, "unpaid");
});

test("the workflow knows its own child-count question in English, Roman Urdu and Urdu, so a bare '0' answers it", () => {
  const workflow = require("../n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json");
  const code = workflow.nodes.find((node) => node.name === "Check AI reply (safety)").parameters.jsCode;
  const start = code.indexOf("const asksForChildCount = ");
  const body = code.slice(start + "const asksForChildCount = ".length, code.indexOf("const asksForGuardian")).trim().replace(/;$/, "");
  const asksForChildCount = new Function(`return ${body}`)();
  assert.equal(asksForChildCount("Before I confirm, how many of the 133 guests are younger than 5?"), true);
  assert.equal(asksForChildCount("Aapke 133 guests mein se kitne bachay 5 saal se chhotay hain?"), true);
  assert.equal(asksForChildCount("133 مہمانوں میں سے کتنے بچے عمر 5 سال سے کم ہیں؟"), true);
  assert.equal(asksForChildCount("How many guests?"), false);
});

test("an edit form with an empty room id and check-out date saves (Mongoose cannot store an empty string as an id)", async () => {
  const existing = savedBooking();
  let update = null;
  Booking.findOne = async () => existing;
  Booking.findOneAndUpdate = async (filter, changes) => {
    // Cast the way Mongoose does for the real update, so an empty id fails here as it does on the server.
    for (const field of ["roomTypeId", "checkOutDate"]) Booking.schema.path(field).castForQuery(null, changes[field]);
    update = changes;
    return savedBooking(changes);
  };
  assert.throws(() => Booking.schema.path("roomTypeId").castForQuery(null, ""), /Cast to ObjectId failed/);
  const res = fakeResponse();
  await bookingController.updateBooking({ params: { id: ID }, body: { roomTypeId: "", checkOutDate: "", customerName: "Usman", notifyCustomer: false }, admin: { _id: "admin1", restaurantId: HOTEL }, app: { get: () => null } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(update.roomTypeId, null);
  assert.equal(update.checkOutDate, null);
});
