const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const Booking = require("../models/Booking");
const Chat = require("../models/Chat");
const DashboardNotification = require("../models/DashboardNotification");
const SupportSettings = require("../models/SupportSettings");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const messageTemplates = require("../services/messageTemplates");
const WeddingBooking = require("../models/WeddingBooking");
const Module = require("node:module");
const reminderQueuePath = require.resolve("../services/reminderQueue");
const originalReminderQueueModule = require.cache[reminderQueuePath];
const mockedReminderQueueModule = new Module(reminderQueuePath);
mockedReminderQueueModule.filename = reminderQueuePath;
mockedReminderQueueModule.loaded = true;
mockedReminderQueueModule.exports = { scheduleJob: async () => {}, cancelJob: async () => {} };
require.cache[reminderQueuePath] = mockedReminderQueueModule;
const { capturePaymentScreenshot } = require("../controllers/bookingController");
if (originalReminderQueueModule) require.cache[reminderQueuePath] = originalReminderQueueModule;
else delete require.cache[reminderQueuePath];

const queryResult = (result) => ({
  sort() { return this; },
  select() { return this; },
  limit() { return Promise.resolve(result); },
  lean() { return Promise.resolve(result); },
});

test("saveOnly media still links a requested payment proof and alerts the CRM number", async () => {
  const booking = new Booking({
    restaurantId: "restaurant-1",
    customerName: "Test Customer",
    customerPhone: "923001234567",
    package: "Hi-Tea Buffet",
    status: "pending",
    paymentStatus: "unpaid",
    advanceAmount: 1000,
    advancePercent: 10,
    totalAmount: 10000,
    bookingDate: new Date(),
  });
  booking.createdAt = new Date();
  booking.save = async () => booking;

  const original = {
    bookingFind: Booking.find,
    weddingBookingFind: WeddingBooking.find,
    chatFindOne: Chat.findOne,
    chatCreate: Chat.create,
    dashboardFindOne: DashboardNotification.findOne,
    dashboardCreate: DashboardNotification.create,
    supportFindOne: SupportSettings.findOne,
    templateFind: MessageTemplate.find,
    settingFindOne: Setting.findOne,
    axiosPost: axios.post,
    env: Object.fromEntries([
      "N8N_API_KEY",
      "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_ACCESS_TOKEN",
      "WHATSAPP_TOKEN",
      "WHATSAPP_CS_TEAM_NUMBER",
    ].map((key) => [key, process.env[key]])),
  };
  const outgoing = [];
  let savedChatRecords = 0;
  try {
    process.env.N8N_API_KEY = "";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-id";
    process.env.WHATSAPP_ACCESS_TOKEN = "test-token";
    process.env.WHATSAPP_TOKEN = "";
    process.env.WHATSAPP_CS_TEAM_NUMBER = "923111111111";

    Booking.find = () => queryResult([booking]);
    WeddingBooking.find = () => queryResult([]);
    Chat.findOne = () => queryResult({
      customerMessage: "",
      botReply: "After payment, send the payment screenshot here.",
      createdAt: new Date(),
    });
    Chat.create = async () => {
      savedChatRecords += 1;
      return {};
    };
    DashboardNotification.findOne = async () => null;
    DashboardNotification.create = async (data) => ({ ...data, toObject: () => data });
    // The replies come from the message templates now; without a database the built-in starting texts are used.
    MessageTemplate.find = () => ({ lean: async () => [] });
    Setting.findOne = () => ({ select: () => ({ lean: async () => null }), lean: async () => null });
    messageTemplates.clearTemplateCache();
    SupportSettings.findOne = () => ({
      lean: async () => ({ whatsappAlertNumbers: { payment_alert: "+92 300 7654321" } }),
    });
    axios.post = async (url, payload) => {
      outgoing.push({ url, payload });
      return { data: { messages: [{ id: "wamid.test" }] } };
    };

    let responseBody;
    const req = {
      body: {
        url: "https://cdn.example.test/payment-proof.jpg",
        mediaType: "image",
        customerPhone: "923001234567",
        caption: "",
        saveOnly: true,
      },
      restaurantId: "restaurant-1",
      params: {},
      get: () => "",
      app: { get: () => null },
    };
    const res = { json: (body) => { responseBody = body; } };

    await capturePaymentScreenshot(req, res);

    assert.equal(responseBody.attachedToBooking, true);
    assert.equal(responseBody.data.paymentStatus, "proof_received");
    assert.equal(savedChatRecords, 1, "saveOnly should not add an automatic customer reply");
    assert.equal(outgoing.length, 1, "the payment alert should be sent once");
    assert.equal(outgoing[0].payload.to, "923007654321", "the CRM payment-alert number should take priority");
    assert.equal(outgoing[0].payload.image.link, "https://cdn.example.test/payment-proof.jpg");
  } finally {
    Booking.find = original.bookingFind;
    WeddingBooking.find = original.weddingBookingFind;
    Chat.findOne = original.chatFindOne;
    Chat.create = original.chatCreate;
    DashboardNotification.findOne = original.dashboardFindOne;
    DashboardNotification.create = original.dashboardCreate;
    SupportSettings.findOne = original.supportFindOne;
    MessageTemplate.find = original.templateFind;
    Setting.findOne = original.settingFindOne;
    messageTemplates.clearTemplateCache();
    axios.post = original.axiosPost;
    for (const [key, value] of Object.entries(original.env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
