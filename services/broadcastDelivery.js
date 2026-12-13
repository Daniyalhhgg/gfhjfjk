const Chat = require("../models/Chat");
const waClient = require("./whatsappClient");
const { classify } = require("./whatsappErrors");
const { pickTemplate, bodyParameters } = require("./whatsappTemplates");
const logger = require("../utils/logger");

// Sends one customer's parts of a campaign (step P7.7). Parts are independent: a picture that fails never stops the text,
// and a customer that fails never stops the campaign. Each part keeps its own status and error code.
//   Inside the 24-hour window: each media file as a normal message, then the text as its own message.
//   Outside the window: each media file with its approved media template (which also carries the text); if that template
//   is missing or fails, the approved text template, so the words still arrive.

const MEDIA_ORDER = ["image", "video", "audio", "document"];
const TEXT_PART = "text";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const languageForTemplates = (language) => (language === "ur" ? "ur" : "en"); // Roman Urdu is written in Latin script, so it uses English templates

const mediaUrlsOf = (campaign) => ({
  image: campaign.media.imageUrl, video: campaign.media.videoUrl, audio: campaign.media.audioUrl, document: campaign.media.documentUrl,
});

// The parts a new recipient starts with: every media file in the campaign, then the text.
const initialParts = (campaign) => {
  const urls = mediaUrlsOf(campaign);
  const parts = MEDIA_ORDER.filter((type) => urls[type]).map((type) => ({ type, status: "pending" }));
  if (campaign.message) parts.push({ type: TEXT_PART, status: "pending" });
  return parts;
};

const freePayload = (to, type, url) => ({
  messaging_product: "whatsapp", to, type,
  [type]: type === "document" ? { link: url, filename: String(url).split("/").pop().split("?")[0].slice(0, 100) || "document" } : { link: url },
});

const mediaTemplatePayload = (to, template, type, url, context) => ({
  messaging_product: "whatsapp", to, type: "template",
  template: {
    name: template.name, language: { code: template.language },
    components: [
      { type: "header", parameters: [{ type, [type]: { link: url } }] },
      ...(template.bodyParamCount === 0 && template.source === "library" ? [] : [{ type: "body", parameters: bodyParameters(template, context) }]),
    ],
  },
});

const textTemplatePayload = (to, template, context) => ({
  messaging_product: "whatsapp", to, type: "template",
  template: {
    name: template.name, language: { code: template.language },
    ...(template.bodyParamCount === 0 && template.source === "library" ? {} : { components: [{ type: "body", parameters: bodyParameters(template, context) }] }),
  },
});

// One send with retries for "try again" answers (rate limit). Returns { ok, response } or { ok:false, found }.
const attempt = async (send, { maxAttempts, retryDelayMs, wait = sleep }) => {
  let tries = 0;
  for (;;) {
    tries += 1;
    try {
      return { ok: true, response: await send(), tries };
    } catch (error) {
      const found = classify(error);
      if (found.retryable && tries < maxAttempts) { await wait(retryDelayMs * tries); continue; }
      return { ok: false, found, tries };
    }
  }
};

const saveHistory = async ({ campaign, recipient, part, reply, messageId, io, via }) => {
  try {
    const chat = await Chat.create({
      restaurantId: campaign.restaurantId,
      customerPhone: recipient.phone,
      customerName: recipient.name || "WhatsApp Customer",
      customerMessage: "",
      botReply: reply,
      mediaUrl: part.type === TEXT_PART ? "" : mediaUrlsOf(campaign)[part.type] || "",
      messageType: part.type === TEXT_PART ? "text" : part.type,
      sender: "admin", direction: "admin_to_customer", source: "broadcast", status: "sent",
      metadata: { campaignId: String(campaign._id), category: campaign.category, item: campaign.item, whatsappMessageId: messageId || "", template: via !== "free" },
    });
    if (io) io.to("chat-admins").emit("whatsapp-new-message", {
      phone: recipient.phone, customerMessage: "", botReply: reply, mediaUrl: chat.mediaUrl || "", mediaType: part.type === TEXT_PART ? "" : part.type,
      timestamp: chat.createdAt, isBot: false, chatId: chat._id,
    });
    return true;
  } catch (error) {
    logger.warn(`[Broadcast] Sent, but chat history was not saved for campaign ${campaign._id}: ${error.message}`);
    return false;
  }
};

const mark = (part, patch) => Object.assign(part, patch);

// Staff see the plain message; the developer needs Meta's own words, so they go to the server log too.
const logFailure = (recipient, part, found) => {
  logger.warn(`[Broadcast] ${part.type} to ...${String(recipient.phone || "").slice(-4)} failed: ${found.code} (Meta ${found.metaCode || "-"}) ${found.detail || ""}`);
};

// Works through the pending parts of one recipient. Mutates recipient.parts and recipient.status; the caller saves.
const deliverRecipient = async ({ campaign, recipient, settings, language = "en", io = null, send = waClient.sendMessage, wait = sleep, pick = pickTemplate, now = () => new Date() }) => {
  const urls = mediaUrlsOf(campaign);
  const templateLanguage = languageForTemplates(language);
  const context = { message: campaign.message, customerName: recipient.name, category: campaign.category };
  const retry = { maxAttempts: settings.maxPartAttempts, retryDelayMs: settings.retryDelayMs, wait };
  const sendPayload = (payload) => () => send(payload).then((response) => (response && response.data !== undefined ? response.data : response));
  const record = async (part, via, result, reply) => {
    mark(part, { via, attempts: (part.attempts || 0) + result.tries, status: "sent", errorCode: "", detail: "", sentAt: now() });
    const messageId = (result.response && result.response.messages && result.response.messages[0] && result.response.messages[0].id) || "";
    mark(part, { messageId });
    await saveHistory({ campaign, recipient, part, reply, messageId, io, via });
  };
  const fail = (part, via, result) => logFailure(recipient, part, result.found) || mark(part, { via, attempts: (part.attempts || 0) + result.tries, status: "failed", errorCode: result.found.code, detail: result.found.detail });

  const pending = (type) => recipient.parts.find((part) => part.type === type && part.status === "pending");
  let textCarried = false; // a media template already delivered the words
  const fellBack = [];

  for (const type of MEDIA_ORDER) {
    const part = pending(type);
    if (!part) continue;
    const url = urls[type];
    if (recipient.inWindow) {
      const result = await attempt(sendPayload(freePayload(recipient.phone, type, url)), retry);
      if (result.ok) await record(part, "free", result, `${type} campaign media sent`); else fail(part, "free", result);
    } else if (type === "audio") {
      mark(part, { via: "free", status: "skipped", errorCode: "WA_OUTSIDE_24H", detail: "Voice notes can only be sent inside the 24-hour window." });
    } else {
      const template = await pick({ restaurantId: campaign.restaurantId, purpose: "broadcast", headerType: type, language: templateLanguage });
      if (!template) {
        mark(part, { via: "template", status: "skipped", errorCode: "WA_TEMPLATE_MISSING", detail: `No approved ${type} template.` });
        fellBack.push(part);
      } else {
        const result = await attempt(sendPayload(mediaTemplatePayload(recipient.phone, template, type, url, context)), retry);
        if (result.ok) {
          await record(part, "template", result, campaign.message || `${type} campaign media sent`);
          if (campaign.message) textCarried = true;
        } else {
          fail(part, "template", result);
          fellBack.push(part);
        }
      }
    }
  }

  const textPart = pending(TEXT_PART);
  if (textPart) {
    if (textCarried) {
      mark(textPart, { via: "template", status: "sent", errorCode: "", detail: "Delivered with the media template.", sentAt: now() });
    } else if (recipient.inWindow) {
      const result = await attempt(sendPayload({ messaging_product: "whatsapp", to: recipient.phone, type: "text", text: { body: campaign.message } }), retry);
      if (result.ok) await record(textPart, "free", result, campaign.message); else fail(textPart, "free", result);
    } else {
      const template = await pick({ restaurantId: campaign.restaurantId, purpose: "broadcast", headerType: "none", language: templateLanguage });
      if (!template) {
        mark(textPart, { via: "text_template", status: "failed", errorCode: "WA_TEMPLATE_MISSING", detail: "No approved text template." });
      } else {
        const result = await attempt(sendPayload(textTemplatePayload(recipient.phone, template, context)), retry);
        if (result.ok) await record(textPart, "text_template", result, campaign.message); else fail(textPart, "text_template", result);
      }
    }
    // The words arrived although a media part could not be sent: say so, so staff know the picture was replaced by text.
    if (textPart.status === "sent") fellBack.forEach((part) => { if (part.status !== "sent") mark(part, { status: "fell_back" }); });
  }

  recipient.processedAt = now();
  recipient.status = summarize(recipient.parts);
  return recipient;
};

// sent = everything reached the customer; partial = some did; failed = nothing did.
const summarize = (parts) => {
  const delivered = parts.filter((part) => part.status === "sent").length;
  const fell = parts.filter((part) => part.status === "fell_back").length;
  const problems = parts.filter((part) => ["failed", "skipped"].includes(part.status)).length;
  if (delivered + fell === 0) return parts.length ? "failed" : "skipped";
  return problems ? "partial" : "sent";
};

module.exports = { deliverRecipient, initialParts, summarize, attempt, MEDIA_ORDER, TEXT_PART, mediaUrlsOf, languageForTemplates };
