const WhatsAppTemplate = require("../models/WhatsAppTemplate");
const waClient = require("./whatsappClient");
const AppError = require("../errors/AppError");
const { getMediaTemplateConfig, templateParamText } = require("../utils/broadcastMedia");

// The library of Meta-approved templates (step P7.6). Meta owns name, status and parameters; staff choose the purposes and
// the default per purpose, header type and language. The old .env template names stay as a fallback until the library is filled.

const STATUS_MAP = Object.freeze({ APPROVED: "approved", PENDING: "pending", IN_APPEAL: "pending", REJECTED: "rejected", PAUSED: "paused", DISABLED: "disabled", FLAGGED: "paused" });
const CATEGORY_MAP = Object.freeze({ MARKETING: "marketing", UTILITY: "utility", AUTHENTICATION: "authentication" });
const HEADER_MAP = Object.freeze({ TEXT: "text", IMAGE: "image", VIDEO: "video", DOCUMENT: "document" });

// Meta's template -> our fields. Pure, so it can be tested with sample Meta answers.
const parseMetaTemplate = (raw) => {
  const components = Array.isArray(raw.components) ? raw.components : [];
  const header = components.find((item) => item.type === "HEADER");
  const body = components.find((item) => item.type === "BODY");
  const buttons = components.find((item) => item.type === "BUTTONS");
  const bodyText = (body && body.text) || "";
  const indexes = [...bodyText.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1]));
  return {
    name: raw.name,
    language: raw.language,
    metaId: String(raw.id || ""),
    category: CATEGORY_MAP[String(raw.category || "").toUpperCase()] || "",
    headerType: (header && HEADER_MAP[String(header.format || "").toUpperCase()]) || "none",
    bodyText,
    bodyParamCount: indexes.length ? Math.max(...indexes) : 0,
    buttons: ((buttons && buttons.buttons) || []).map((button) => button.text).filter(Boolean),
    status: STATUS_MAP[String(raw.status || "").toUpperCase()] || "pending",
  };
};

const fetchAll = async (wabaId, fetchPage) => {
  const all = [];
  let after;
  for (let page = 0; page < 20; page += 1) {
    const response = await fetchPage(wabaId, after ? { after } : {});
    const data = response.data || {};
    all.push(...(data.data || []));
    after = data.paging && data.paging.next && data.paging.cursors && data.paging.cursors.after;
    if (!after) break;
  }
  return all;
};

// Copies the templates from Meta. Staff-set purposes, defaults and parameter mapping are kept; a template that
// vanished from Meta is marked disabled so it is no longer offered.
const syncTemplates = async (restaurantId, { wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID, fetchPage = waClient.getTemplates, now = new Date() } = {}) => {
  if (!wabaId) throw new AppError("WHATSAPP_NOT_CONFIGURED", { message: "WHATSAPP_BUSINESS_ACCOUNT_ID is not set, so templates cannot be read from Meta." });
  let raws;
  try {
    raws = await fetchAll(wabaId, fetchPage);
  } catch (error) {
    const { classify } = require("./whatsappErrors");
    const found = classify(error);
    throw new AppError(found.code, { cause: error });
  }
  const seen = new Set();
  let added = 0; let updated = 0;
  for (const raw of raws) {
    const fields = parseMetaTemplate(raw);
    if (!fields.name || !fields.language) continue;
    seen.add(`${fields.name}|${fields.language}`);
    const existing = await WhatsAppTemplate.findOne({ restaurantId, name: fields.name, language: fields.language });
    if (existing) {
      Object.assign(existing, fields, { lastSyncedAt: now });
      await existing.save();
      updated += 1;
    } else {
      await WhatsAppTemplate.create({ restaurantId, ...fields, bodyParams: [], purposes: [], isDefault: false, lastSyncedAt: now });
      added += 1;
    }
  }
  const all = await WhatsAppTemplate.find({ restaurantId });
  let disabled = 0;
  for (const template of all) {
    if (!seen.has(`${template.name}|${template.language}`) && template.status !== "disabled") {
      template.status = "disabled"; template.lastSyncedAt = now; await template.save(); disabled += 1;
    }
  }
  return { added, updated, disabled, total: raws.length };
};

const listTemplates = (restaurantId) => WhatsAppTemplate.find({ restaurantId }).sort({ name: 1, language: 1 }).lean();

// Staff choose what a template is for. Only approved templates can be given a purpose; one default per purpose, header and language.
const updateTemplate = async (restaurantId, id, patch) => {
  const template = await WhatsAppTemplate.findOne({ _id: id, restaurantId });
  if (!template) throw new AppError("NOT_FOUND");
  if (patch.purposes !== undefined) {
    if (!Array.isArray(patch.purposes) || patch.purposes.some((item) => !WhatsAppTemplate.PURPOSES.includes(item))) throw new AppError("VALIDATION_FAILED", { message: "Unknown purpose." });
    template.purposes = [...new Set(patch.purposes)];
  }
  if (patch.bodyParams !== undefined) {
    if (!Array.isArray(patch.bodyParams) || patch.bodyParams.length > 10) throw new AppError("VALIDATION_FAILED", { message: "bodyParams must be a short list." });
    template.bodyParams = patch.bodyParams;
  }
  if (patch.isDefault !== undefined) {
    if (patch.isDefault && template.status !== "approved") throw new AppError("VALIDATION_FAILED", { message: "Only an approved template can be the default." });
    template.isDefault = Boolean(patch.isDefault);
  }
  if (template.isDefault && template.status === "approved") {
    // One default per purpose, header type and language: clear the others that share a purpose.
    await WhatsAppTemplate.updateMany({
      restaurantId, _id: { $ne: template._id }, isDefault: true, headerType: template.headerType, language: template.language, purposes: { $in: template.purposes },
    }, { $set: { isDefault: false } });
  }
  await template.save();
  return template.toObject();
};

// What a send needs for one template: which CRM value goes into each {{n}}.
const bodyParameters = (template, context) => {
  const count = template.bodyParamCount || (template.bodyParams || []).length || 1;
  const sources = template.bodyParams && template.bodyParams.length ? template.bodyParams : ["message"];
  const values = { message: context.message || "", customer_name: context.customerName || "", category: context.category || "" };
  return Array.from({ length: count }, (_, index) => ({ type: "text", text: templateParamText(values[sources[index] || sources[0]]) }));
};

// The environment-variable templates used before the library existed.
const envFallback = ({ purpose, headerType, env = process.env }) => {
  if (purpose === "reminder" && headerType === "none") {
    const name = String(env.WHATSAPP_REMINDER_TEMPLATE_NAME || "").trim();
    return name ? { name, language: String(env.WHATSAPP_REMINDER_TEMPLATE_LANGUAGE || "en").trim(), headerType: "none", bodyParams: ["message"], bodyParamCount: 1, source: "env" } : null;
  }
  if (purpose !== "broadcast") return null;
  if (headerType === "none") {
    const name = String(env.WHATSAPP_BROADCAST_TEMPLATE_NAME || "").trim();
    return name ? { name, language: String(env.WHATSAPP_BROADCAST_TEMPLATE_LANGUAGE || "en").trim(), headerType: "none", bodyParams: ["message"], bodyParamCount: 1, source: "env" } : null;
  }
  const config = getMediaTemplateConfig(headerType, env);
  return config ? { name: config.name, language: config.language, headerType, bodyParams: ["message"], bodyParamCount: 1, source: "env" } : null;
};

// Chooses an approved template for a purpose, header type and language. Default first, then English, then the .env fallback.
const pickTemplate = async ({ restaurantId, purpose, headerType = "none", language = "en", env = process.env }) => {
  const rows = await WhatsAppTemplate.find({ restaurantId, status: "approved", purposes: purpose, headerType }).lean();
  const rank = (row) => (row.language === language ? 0 : row.language === "en" ? 1 : 2) * 2 + (row.isDefault ? 0 : 1);
  const best = [...rows].sort((a, b) => rank(a) - rank(b))[0];
  if (best) return { ...best, source: "library" };
  return envFallback({ purpose, headerType, env });
};

module.exports = { parseMetaTemplate, syncTemplates, listTemplates, updateTemplate, pickTemplate, bodyParameters, envFallback, STATUS_MAP };
