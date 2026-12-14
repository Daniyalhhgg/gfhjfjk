const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("module");

// The campaign service loads the notification service, which is fine, but nothing here may open Redis.
const queuePath = require.resolve("../services/reminderQueue");
const stub = new Module(queuePath); stub.filename = queuePath; stub.loaded = true; stub.exports = { scheduleJob: async () => {}, cancelJob: async () => {} };
require.cache[queuePath] = stub;

const BroadcastCampaign = require("../models/BroadcastCampaign");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const BroadcastSchedule = require("../models/BroadcastSchedule");
const CustomerProfile = require("../models/CustomerProfile");
const CustomerLanguage = require("../models/CustomerLanguage");
const Chat = require("../models/Chat");
const Setting = require("../models/Setting");
const DashboardNotification = require("../models/DashboardNotification");
const { classify } = require("../services/whatsappErrors");
const { deliverRecipient, initialParts, summarize } = require("../services/broadcastDelivery");
const service = require("../services/broadcastCampaignService");
const { mergeSettings } = require("../services/broadcastSettings");
const { parseMetaTemplate, pickTemplate, bodyParameters } = require("../services/whatsappTemplates");

const HOTEL = "hotel-1";
const SETTINGS = { ...mergeSettings({}), sendDelayMs: 0, retryDelayMs: 0 };
const metaError = (code, status = 400) => ({ response: { status, data: { error: { code, message: `meta ${code}` } } } });
const ok = (id) => ({ data: { messages: [{ id }] } });
const noWait = async () => {};
const TEXT_TEMPLATE = { name: "offer_text", language: "en", headerType: "none", bodyParams: ["message"], bodyParamCount: 1, source: "library" };
const IMAGE_TEMPLATE = { name: "offer_image", language: "en", headerType: "image", bodyParams: ["message"], bodyParamCount: 1, source: "library" };
const templates = (available) => async ({ headerType }) => available[headerType] || null;

const makeCampaign = (extra = {}) => ({
  _id: "c1", restaurantId: HOTEL, category: "Dinner", item: "", message: "Dinner offer tonight",
  media: { imageUrl: "https://x.test/a.jpg", videoUrl: "", audioUrl: "", documentUrl: "" }, ...extra,
});
const makeRecipient = (campaign, extra = {}) => ({ phone: "923001112222", name: "Sara", inWindow: true, status: "pending", parts: initialParts(campaign).map((part) => ({ ...part })), ...extra });
Chat.create = async () => ({ createdAt: new Date(), mediaUrl: "" });

test("each Meta code becomes one catalogue code with an action", () => {
  const expected = { 131047: "WA_OUTSIDE_24H", 131026: "WA_UNDELIVERABLE", 131030: "WA_RECIPIENT_NOT_ALLOWED", 131021: "WA_UNDELIVERABLE", 130429: "WA_RATE_LIMIT", 131056: "WA_RATE_LIMIT", 190: "WA_TOKEN_EXPIRED", 132000: "WA_TEMPLATE_PARAMS", 99999: "WA_SEND_FAILED" };
  Object.entries(expected).forEach(([meta, code]) => assert.equal(classify(metaError(Number(meta))).code, code, meta));
  assert.equal(classify({ response: { status: 429, data: {} } }).code, "WA_RATE_LIMIT");
  assert.equal(classify(new Error("WhatsApp Cloud API credentials are not configured.")).code, "WHATSAPP_NOT_CONFIGURED");
  assert.equal(classify(metaError(130429)).retryable, true);
  assert.equal(classify(metaError(131026)).retryable, false);
  assert.equal(classify(metaError(190)).action, "renew_whatsapp_token");
});

test("inside the 24-hour window the picture and the text are two separate messages", async () => {
  const campaign = makeCampaign();
  const recipient = makeRecipient(campaign);
  const sent = [];
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, send: async (payload) => { sent.push(payload.type); return ok(`id${sent.length}`); }, wait: noWait });
  assert.deepEqual(sent, ["image", "text"]);
  assert.equal(recipient.status, "sent");
  assert.deepEqual(recipient.parts.map((part) => part.status), ["sent", "sent"]);
});

test("a failed picture never stops the text", async () => {
  const campaign = makeCampaign();
  const recipient = makeRecipient(campaign);
  const send = async (payload) => { if (payload.type === "image") throw metaError(131053); return ok("t1"); };
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, send, wait: noWait });
  assert.equal(recipient.parts.find((part) => part.type === "image").status, "failed");
  assert.equal(recipient.parts.find((part) => part.type === "image").errorCode, "WA_MEDIA_INVALID");
  assert.equal(recipient.parts.find((part) => part.type === "text").status, "sent");
  assert.equal(recipient.status, "partial");
});

test("a broken video link does not stop the picture or the text", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "https://x.test/a.jpg", videoUrl: "https://x.test/broken.mp4", audioUrl: "", documentUrl: "" } });
  const recipient = makeRecipient(campaign);
  const send = async (payload) => { if (payload.type === "video") throw metaError(131053); return ok("ok"); };
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, send, wait: noWait });
  const byType = Object.fromEntries(recipient.parts.map((part) => [part.type, part.status]));
  assert.deepEqual(byType, { image: "sent", video: "failed", text: "sent" });
});

test("outside the window the media template carries the text too", async () => {
  const campaign = makeCampaign();
  const recipient = makeRecipient(campaign, { inWindow: false });
  const sent = [];
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, pick: templates({ image: IMAGE_TEMPLATE, none: TEXT_TEMPLATE }), send: async (payload) => { sent.push(payload.template.name); return ok("m"); }, wait: noWait });
  assert.deepEqual(sent, ["offer_image"]);
  const text = recipient.parts.find((part) => part.type === "text");
  assert.equal(text.status, "sent");
  assert.equal(text.via, "template");
  assert.equal(recipient.status, "sent");
});

test("a rejected image template falls back to the text template, so the words still arrive", async () => {
  const campaign = makeCampaign();
  const recipient = makeRecipient(campaign, { inWindow: false });
  const sent = [];
  const send = async (payload) => { sent.push(payload.template.name); return ok("m"); };
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, pick: templates({ none: TEXT_TEMPLATE }), send, wait: noWait });
  assert.deepEqual(sent, ["offer_text"]);
  const image = recipient.parts.find((part) => part.type === "image");
  assert.equal(image.status, "fell_back");
  assert.equal(image.errorCode, "WA_TEMPLATE_MISSING");
  assert.equal(recipient.parts.find((part) => part.type === "text").via, "text_template");
  assert.equal(recipient.status, "sent");
});

test("an image template that Meta rejects at send time also falls back to the text template", async () => {
  const campaign = makeCampaign();
  const recipient = makeRecipient(campaign, { inWindow: false });
  const send = async (payload) => { if (payload.template.name === "offer_image") throw metaError(132000); return ok("m"); };
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, pick: templates({ image: IMAGE_TEMPLATE, none: TEXT_TEMPLATE }), send, wait: noWait });
  const image = recipient.parts.find((part) => part.type === "image");
  assert.equal(image.status, "fell_back");
  assert.equal(image.errorCode, "WA_TEMPLATE_PARAMS");
  assert.equal(recipient.parts.find((part) => part.type === "text").status, "sent");
});

test("with no text template either, the customer is failed with a code and nothing else breaks", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "", documentUrl: "" } });
  const recipient = makeRecipient(campaign, { inWindow: false });
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, pick: templates({}), send: async () => ok("x"), wait: noWait });
  assert.equal(recipient.status, "failed");
  assert.equal(recipient.parts[0].errorCode, "WA_TEMPLATE_MISSING");
});

test("a voice note outside the window is skipped with its reason, the text still goes", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "https://x.test/v.mp3", documentUrl: "" } });
  const recipient = makeRecipient(campaign, { inWindow: false });
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, pick: templates({ none: TEXT_TEMPLATE }), send: async () => ok("t"), wait: noWait });
  assert.equal(recipient.parts.find((part) => part.type === "audio").errorCode, "WA_OUTSIDE_24H");
  assert.equal(recipient.status, "partial");
});

test("a rate-limit answer is retried and the retry succeeds", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "", documentUrl: "" } });
  const recipient = makeRecipient(campaign);
  let calls = 0;
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, send: async () => { calls += 1; if (calls < 3) throw metaError(130429); return ok("done"); }, wait: noWait });
  assert.equal(calls, 3);
  assert.equal(recipient.parts[0].status, "sent");
  assert.equal(recipient.parts[0].attempts, 3);
});

test("a rate limit that never clears stops after the allowed attempts", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "", documentUrl: "" } });
  const recipient = makeRecipient(campaign);
  let calls = 0;
  await deliverRecipient({ campaign, recipient, settings: SETTINGS, send: async () => { calls += 1; throw metaError(130429); }, wait: noWait });
  assert.equal(calls, SETTINGS.maxPartAttempts);
  assert.equal(recipient.parts[0].errorCode, "WA_RATE_LIMIT");
});

test("summaries: sent, partial, failed", () => {
  assert.equal(summarize([{ status: "sent" }, { status: "sent" }]), "sent");
  assert.equal(summarize([{ status: "sent" }, { status: "failed" }]), "partial");
  assert.equal(summarize([{ status: "failed" }]), "failed");
});

// ---------- the campaign itself (models replaced by in-memory stand-ins) ----------
const fakeStore = (campaign, recipients) => {
  const counts = { total: recipients.length, pending: recipients.length, sent: 0, partial: 0, failed: 0, skipped: 0 };
  const doc = { ...campaign, status: "running", counts, parts: {}, errorsByCode: new Map(), warnings: [], save: async () => {}, toObject() { return { ...this }; } };
  const bump = (path, by) => {
    const keys = path.split(".");
    if (keys[0] === "errorsByCode") { doc.errorsByCode.set(keys[1], (doc.errorsByCode.get(keys[1]) || 0) + by); return; }
    let target = doc; keys.slice(0, -1).forEach((key) => { target[key] = target[key] || {}; target = target[key]; });
    target[keys[keys.length - 1]] = (target[keys[keys.length - 1]] || 0) + by;
  };
  BroadcastCampaign.findById = (id) => ({ select: () => ({ lean: async () => ({ _id: id, status: doc.status }) }), lean: async () => ({ ...doc }) });
  BroadcastCampaign.updateOne = async (filter, update) => { Object.entries(update.$inc || {}).forEach(([path, by]) => bump(path, by)); return {}; };
  BroadcastCampaign.findOneAndUpdate = async () => { doc.finishedAt = new Date(); return doc; };
  BroadcastRecipient.find = () => ({ limit: async (n) => recipients.filter((row) => row.status === "pending").slice(0, n) });
  CustomerLanguage.find = () => ({ select: () => ({ lean: async () => [] }) });
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ broadcast: { sendDelayMs: 0 } }) }) });
  DashboardNotification.findOne = async () => null;
  const notices = [];
  DashboardNotification.create = async (data) => { notices.push(data); return { toObject: () => data }; };
  BroadcastSchedule.updateOne = async (filter, update) => { doc.scheduleUpdate = update; return {}; };
  return { doc, notices };
};

const recipientDoc = (campaign, phone, extra = {}) => ({ ...makeRecipient(campaign, { phone }), campaignId: "c1", save: async () => {}, ...extra });

test("one customer failing does not stop the campaign, and the counts add up", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "", documentUrl: "" } });
  const recipients = ["923001", "923002", "923003"].map((phone) => recipientDoc(campaign, phone));
  const { doc, notices } = fakeStore(campaign, recipients);
  const send = async (payload) => { if (payload.to === "923002") throw metaError(131026); return ok("ok"); };
  const closed = await service.runCampaign({ ...campaign, _id: "c1" }, { send, wait: noWait, sleepFn: async () => {} });
  assert.equal(closed.status, "completed");
  assert.deepEqual([doc.counts.sent, doc.counts.failed, doc.counts.pending], [2, 1, 0]);
  assert.equal(doc.errorsByCode.get("WA_UNDELIVERABLE"), 1);
  assert.equal(doc.parts.text.sent, 2);
  assert.equal(doc.parts.text.failed, 1);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].type, "broadcast_failed");
  assert.equal(notices[0].sourceKey, "broadcast:c1");
});

test("when every message fails for one reason the campaign is failed and says why", async () => {
  const campaign = makeCampaign({ media: { imageUrl: "", videoUrl: "", audioUrl: "", documentUrl: "" }, scheduleId: "s1" });
  const recipients = ["923001", "923002"].map((phone) => recipientDoc(campaign, phone));
  const { doc } = fakeStore({ ...campaign }, recipients);
  const closed = await service.runCampaign({ ...campaign, _id: "c1" }, { send: async () => { throw metaError(190, 401); }, wait: noWait, sleepFn: async () => {} });
  assert.equal(closed.status, "failed");
  assert.match(closed.lastError, /expired/);
  assert.equal(doc.errorsByCode.get("WA_TOKEN_EXPIRED"), 2);
  assert.match(doc.scheduleUpdate.$set.lastResult, /0 sent · 2 failed/);
});

test("a campaign that staff stopped does not send anything more", async () => {
  const campaign = makeCampaign();
  const recipients = [recipientDoc(campaign, "923001")];
  const { doc } = fakeStore(campaign, recipients);
  doc.status = "cancelled";
  let sends = 0;
  const closed = await service.runCampaign({ ...campaign, _id: "c1" }, { send: async () => { sends += 1; return ok("x"); }, wait: noWait, sleepFn: async () => {} });
  assert.equal(closed, null);
  assert.equal(sends, 0);
});

test("customers marked do-not-contact are skipped and counted, never messaged", async () => {
  CustomerProfile.find = () => ({ select: () => ({ lean: async () => [
    { phone: "923001", doNotContact: true, marketingConsent: {} },
    { phone: "923002", doNotContact: false, marketingConsent: { value: false, at: new Date() } },
    { phone: "923003", doNotContact: false, marketingConsent: { value: false, at: null } },
  ] }) });
  const reasons = await service.skipReasons(HOTEL, ["923001", "923002", "923003", "923004"]);
  assert.equal(reasons.get("923001"), "do_not_contact");
  assert.equal(reasons.get("923002"), "consent_withdrawn");
  assert.equal(reasons.has("923003"), false);
  assert.equal(reasons.has("923004"), false);
});

test("creating a campaign saves one row per customer and reports warnings without blocking", async () => {
  Setting.findOne = () => ({ select: () => ({ lean: async () => null }) });
  CustomerProfile.find = () => ({ select: () => ({ lean: async () => [{ phone: "923003", doNotContact: true, marketingConsent: {} }] }) });
  let inserted = [];
  const saved = { warnings: [] };
  BroadcastCampaign.create = async (data) => Object.assign(saved, { _id: "c9", ...data, counts: { ...data.counts }, save: async () => {} });
  BroadcastRecipient.insertMany = async (rows) => { inserted = rows; };
  const fresh = new Date();
  const segment = async () => ({ customers: [
    { phone: "923001", name: "A", latestInboundAt: fresh },
    { phone: "923002", name: "B", latestInboundAt: new Date(Date.now() - 48 * 3600 * 1000) },
    { phone: "923003", name: "C", latestInboundAt: fresh },
  ] });
  const campaign = await service.createCampaign({
    restaurantId: HOTEL, adminId: "a1", segment,
    body: { category: "Dinner", message: "Offer", imageUrl: "https://x.test/a.jpg", audioUrl: "https://x.test/v.mp3" },
    probe: async () => ({ status: 404, type: "", bytes: 0 }), pick: async () => null,
  });
  assert.equal(inserted.length, 3);
  assert.equal(inserted.find((row) => row.phone === "923003").status, "skipped");
  assert.equal(inserted.find((row) => row.phone === "923002").inWindow, false);
  assert.deepEqual(campaign.counts, { total: 3, pending: 2, skipped: 1 });
  const codes = campaign.warnings.map((warning) => warning.code);
  assert.ok(codes.includes("WA_MEDIA_INVALID"));
  assert.ok(codes.includes("WA_TEMPLATE_MISSING"));
  assert.ok(codes.includes("WA_OUTSIDE_24H"));
  const missing = campaign.warnings.find((warning) => warning.code === "WA_TEMPLATE_MISSING");
  assert.deepEqual(missing.phones, ["923002"]);
});

test("input rules: category, content, length and https", async () => {
  const settings = mergeSettings({});
  const bad = (body) => assert.throws(() => service.normalizeInput(body, settings), (error) => error.code === "VALIDATION_FAILED");
  bad({ message: "x" });
  bad({ category: "Dinner" });
  bad({ category: "Dinner", message: "x".repeat(settings.textMaxLength + 1) });
  bad({ category: "Dinner", imageUrl: "http://x.test/a.jpg" });
  assert.equal(service.normalizeInput({ category: "Dinner", documentUrl: "https://x.test/menu.pdf" }, settings).media.documentUrl, "https://x.test/menu.pdf");
});

test("resend sends only the parts that failed, to the customers they failed for", async () => {
  const old = { _id: "c1", restaurantId: HOTEL, status: "completed", category: "Dinner", item: "", message: "Offer", media: { imageUrl: "https://x.test/a.jpg" }, scheduleId: null };
  BroadcastCampaign.findOne = async () => old;
  BroadcastRecipient.find = () => ({ lean: async () => [
    { phone: "923001", name: "A", status: "partial", parts: [{ type: "image", status: "failed", errorCode: "WA_SEND_FAILED" }, { type: "text", status: "sent" }] },
    { phone: "923002", name: "B", status: "failed", parts: [{ type: "image", status: "failed" }, { type: "text", status: "failed" }] },
    { phone: "923003", name: "C", status: "sent", parts: [{ type: "image", status: "sent" }, { type: "text", status: "sent" }] },
  ] });
  Chat.find = () => ({ select: () => ({ lean: async () => [{ customerPhone: "923002" }] }) });
  let inserted = [];
  let created;
  BroadcastCampaign.create = async (data) => { created = data; return { _id: "c2", ...data }; };
  BroadcastRecipient.insertMany = async (rows) => { inserted = rows; };
  Setting.findOne = () => ({ select: () => ({ lean: async () => null }) });
  const campaign = await service.resendFailed({ restaurantId: HOTEL, adminId: "a1", campaignId: "c1" });
  assert.equal(campaign._id, "c2");
  assert.equal(created.source, "resend");
  assert.deepEqual(inserted.map((row) => [row.phone, row.parts.map((part) => part.type).join("+"), row.inWindow]), [["923001", "image", false], ["923002", "image+text", true]]);
});

test("a campaign that is still running cannot be resent, and a campaign with nothing failed has nothing to resend", async () => {
  BroadcastCampaign.findOne = async () => ({ _id: "c1", status: "running" });
  await assert.rejects(service.resendFailed({ restaurantId: HOTEL, adminId: "a", campaignId: "c1" }), (error) => error.code === "BROADCAST_NOT_RUNNABLE");
  BroadcastCampaign.findOne = async () => ({ _id: "c1", status: "completed", media: {} });
  BroadcastRecipient.find = () => ({ lean: async () => [{ phone: "1", status: "sent", parts: [{ type: "text", status: "sent" }] }] });
  await assert.rejects(service.resendFailed({ restaurantId: HOTEL, adminId: "a", campaignId: "c1" }), (error) => error.code === "VALIDATION_FAILED");
});

// ---------- template library ----------
test("Meta templates are read into our fields", () => {
  const parsed = parseMetaTemplate({ name: "offer", id: "123", language: "en", status: "APPROVED", category: "MARKETING", components: [
    { type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Hello {{1}}, {{2}}" }, { type: "BUTTONS", buttons: [{ text: "Book" }] },
  ] });
  assert.deepEqual([parsed.status, parsed.headerType, parsed.bodyParamCount, parsed.category, parsed.buttons], ["approved", "image", 2, "marketing", ["Book"]]);
  assert.equal(parseMetaTemplate({ name: "x", language: "ur", status: "PAUSED", components: [] }).status, "paused");
  assert.equal(parseMetaTemplate({ name: "x", language: "ur", status: "REJECTED", components: [] }).status, "rejected");
});

test("template parameters are filled from the CRM values chosen for each position", () => {
  const template = { bodyParamCount: 2, bodyParams: ["customer_name", "message"] };
  assert.deepEqual(bodyParameters(template, { message: "Offer", customerName: "Sara" }), [{ type: "text", text: "Sara" }, { type: "text", text: "Offer" }]);
  assert.deepEqual(bodyParameters({ bodyParams: [] }, { message: "Offer" }), [{ type: "text", text: "Offer" }]);
});

// Meta error 132018: a template field cannot hold a line break, a tab or more than 4 spaces in a row.
test("template parameters never carry line breaks, tabs or long runs of spaces", () => {
  const [param] = bodyParameters({ bodyParams: ["message"] }, { message: "Special offer!\r\n\n20% off\tHi-Tea      today \n  " });
  assert.equal(param.text, "Special offer! | 20% off Hi-Tea today");
  assert.doesNotMatch(param.text, /[\r\n\t]| {5,}/);
});

test("the old .env templates are used until the library has an approved one", async () => {
  const WhatsAppTemplate = require("../models/WhatsAppTemplate");
  WhatsAppTemplate.find = () => ({ lean: async () => [] });
  const env = { WHATSAPP_BROADCAST_TEMPLATE_NAME: "legacy_offer", WHATSAPP_BROADCAST_IMAGE_TEMPLATE_NAME: "legacy_image" };
  assert.equal((await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "none", env })).name, "legacy_offer");
  assert.equal((await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "image", env })).name, "legacy_image");
  assert.equal(await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "video", env }), null);
  assert.equal(await pickTemplate({ restaurantId: HOTEL, purpose: "reminder", headerType: "none", env }), null);
  WhatsAppTemplate.find = () => ({ lean: async () => [
    { name: "ur_default", language: "ur", headerType: "none", isDefault: true, status: "approved" },
    { name: "en_other", language: "en", headerType: "none", isDefault: false, status: "approved" },
    { name: "en_default", language: "en", headerType: "none", isDefault: true, status: "approved" },
  ] });
  assert.equal((await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "none", language: "ur", env })).name, "ur_default");
  assert.equal((await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "none", language: "en", env })).name, "en_default");
  assert.equal((await pickTemplate({ restaurantId: HOTEL, purpose: "broadcast", headerType: "none", language: "fr", env })).name, "en_default");
});
