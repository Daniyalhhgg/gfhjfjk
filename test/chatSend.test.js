const test = require("node:test");
const assert = require("node:assert/strict");

const autoReply = require("../services/reminderAutoReply");
const Chat = require("../models/Chat");
const realtime = require("../realtime/socket");
realtime.getIO = () => ({ to: () => ({ emit: () => {} }) });
const { sendMessage } = require("../controllers/chatController");

const reply = () => { const out = {}; return { out, status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } }; };
const request = { body: { customerPhone: "+92 300 1112222", customerName: "Sara", message: "hi" }, admin: { restaurantId: "hotel-1" } };
const metaError = (code) => ({ response: { status: 400, data: { error: { code, message: `meta ${code}` } } } });

test("a staff message is saved only after WhatsApp accepted it", async () => {
  let sentTo = "";
  autoReply.sendWhatsAppMessage = async (phone) => { sentTo = phone; return { messages: [{ id: "wamid.1" }] }; };
  let saved;
  Chat.create = async (data) => { saved = data; return { _id: "1", createdAt: new Date(), ...data }; };
  const res = reply();
  await sendMessage(request, res);
  assert.equal(sentTo, "923001112222");
  assert.equal(res.out.status, 201);
  assert.equal(saved.messageId, "wamid.1");
});

test("outside 24 hours the approved template is used", async () => {
  autoReply.sendWhatsAppMessage = async () => { throw metaError(131047); };
  let templated = false;
  autoReply.sendWhatsAppTemplate = async (phone, text, options) => { templated = options.restaurantId === "hotel-1"; return { messages: [{ id: "wamid.2" }] }; };
  Chat.create = async (data) => ({ _id: "1", createdAt: new Date(), ...data });
  const res = reply();
  await sendMessage(request, res);
  assert.equal(templated, true);
  assert.equal(res.out.status, 201);
});

test("when WhatsApp refuses, nothing is saved as sent and the reason is returned", async () => {
  autoReply.sendWhatsAppMessage = async () => { throw metaError(131026); };
  let created = false;
  Chat.create = async () => { created = true; return {}; };
  const res = reply();
  await sendMessage(request, res);
  assert.equal(created, false);
  assert.equal(res.out.status, 502);
  assert.equal(res.out.body.code, "WA_UNDELIVERABLE");
});
