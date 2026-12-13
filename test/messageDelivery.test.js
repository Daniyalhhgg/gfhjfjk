const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const MessageDelivery = require("../models/MessageDelivery");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const errorEvents = require("../services/errorEvents");
const { recordStatus, recordStatuses, readStatus } = require("../services/messageDelivery");
const routes = require("../routes/whatsappDeliveryRoutes");

const HOTEL = "hotel-delivery-test";
let saved;
let errors;
let recipientRow;
let recipientUpdates;

test.beforeEach(() => {
  saved = new Map();
  errors = [];
  recipientRow = null;
  recipientUpdates = [];
  MessageDelivery.findOne = (query) => ({ lean: async () => saved.get(query.messageId) || null });
  MessageDelivery.findOneAndUpdate = (query, update) => ({
    lean: async () => {
      const row = { ...(saved.get(query.messageId) || { restaurantId: query.restaurantId, messageId: query.messageId }), ...update.$set };
      saved.set(query.messageId, row);
      return row;
    },
  });
  BroadcastRecipient.findOne = () => ({ select: () => ({ lean: async () => recipientRow }) });
  BroadcastRecipient.updateOne = async (query, update) => { recipientUpdates.push({ query, update }); };
  errorEvents.recordError = (row) => { errors.push(row); return "ERR-TEST"; };
});

test("sent, delivered and read are stored with their own times", async () => {
  await recordStatus(HOTEL, { id: "wamid.1", status: "sent", timestamp: "1796920000", recipient_id: "923001234567" });
  await recordStatus(HOTEL, { id: "wamid.1", status: "delivered", timestamp: "1796920060", recipient_id: "923001234567" });
  const row = await recordStatus(HOTEL, { id: "wamid.1", status: "read", timestamp: "1796920120", recipient_id: "923001234567" });
  assert.equal(row.status, "read");
  assert.equal(row.phone, "923001234567");
  assert.ok(row.deliveredAt && row.readAt);
  assert.equal(row.deliveredAt.toISOString(), new Date(1796920060000).toISOString());
});

test("a status that arrives late does not undo a later one", async () => {
  await recordStatus(HOTEL, { id: "wamid.2", status: "delivered", timestamp: "1796920060" });
  const row = await recordStatus(HOTEL, { id: "wamid.2", status: "sent", timestamp: "1796920000" });
  assert.equal(row.status, "delivered");
});

test("a message WhatsApp accepted but never delivered is recorded as failed with its reason", async () => {
  const row = await recordStatus(HOTEL, {
    id: "wamid.3", status: "failed", timestamp: "1796920000", recipient_id: "923005555555",
    errors: [{ code: 131026, title: "Message undeliverable" }],
  });
  assert.equal(row.status, "failed");
  assert.equal(row.errorCode, "WA_UNDELIVERABLE");
  assert.equal(row.metaCode, 131026);
  assert.ok(row.failedAt);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "WA_UNDELIVERABLE");
  assert.equal(errors[0].customerPhone, "923005555555");
});

test("a failed broadcast message is marked failed on that campaign recipient", async () => {
  recipientRow = { campaignId: "camp1", phone: "923005555555" };
  const row = await recordStatus(HOTEL, { id: "wamid.4", status: "failed", timestamp: "1796920000", errors: [{ code: 131030, title: "Recipient not in allowed list" }] });
  assert.equal(row.source, "broadcast");
  assert.equal(String(row.campaignId), "camp1");
  assert.equal(recipientUpdates.length, 1);
  assert.equal(recipientUpdates[0].update.$set["parts.$.status"], "failed");
  assert.equal(recipientUpdates[0].update.$set["parts.$.errorCode"], "WA_RECIPIENT_NOT_ALLOWED");
});

test("anything that is not a status we understand is ignored, and one webhook can carry several", async () => {
  assert.equal(readStatus({ id: "x", status: "whatever" }), null);
  assert.equal(await recordStatus(HOTEL, { status: "sent" }), null, "a status without a message id is ignored");
  const stored = await recordStatuses(HOTEL, [
    { id: "wamid.5", status: "sent", timestamp: "1796920000" },
    { id: "wamid.6", status: "delivered", timestamp: "1796920001" },
    { nonsense: true },
  ]);
  assert.equal(stored.length, 2);
  assert.deepEqual(await recordStatuses(HOTEL, null), []);
});

test("the workflow sends the statuses to the CRM on its own branch, and the message path is untouched", () => {
  const file = path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json");
  const workflow = JSON.parse(fs.readFileSync(file, "utf8"));
  const names = workflow.nodes.map((node) => node.name);
  assert.ok(names.includes("Only delivery status updates"));
  assert.ok(names.includes("Record delivery status in CRM"));
  const fromWebhook = workflow.connections["Customer sends WhatsApp message"].main[0].map((link) => link.node);
  assert.ok(fromWebhook.includes("Only real customer messages (ignore status updates)"), "the customer path still runs");
  assert.ok(fromWebhook.includes("Only delivery status updates"));
  const record = workflow.nodes.find((node) => node.name === "Record delivery status in CRM");
  assert.equal(record.onError, "continueRegularOutput");
  assert.match(record.parameters.url, /\/api\/whatsapp\/delivery-status/);
  assert.equal(workflow.connections["Record delivery status in CRM"], undefined, "the status branch ends there");
  const statusRoute = routes.stack.find((item) => item.route && item.route.path === "/delivery-status");
  assert.equal(statusRoute.route.stack[0].name, "botAuth");
});
