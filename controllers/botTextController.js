const KeywordList = require("../models/KeywordList");
const MessageTemplate = require("../models/MessageTemplate");
const AppError = require("../errors/AppError");
const { recordAudit } = require("../services/auditLog");
const { applyAgentVoice } = require("../services/agentVoice");
const { loadKeywordLists, clearKeywordCache, validateKeywordInput } = require("../services/keywordService");
const { loadTemplates, clearTemplateCache, renderMessage, validateTemplateInput } = require("../services/messageTemplates");
const { resolveLanguage, setLanguage } = require("../services/languageService");

const botRestaurant = (req) => req.restaurantId || req.admin?.restaurantId;

// ---- Language (P4.1) ----
exports.resolve = async (req, res, next) => {
  try {
    const { phone, text, mediaType } = req.body || {};
    res.json({ success: true, data: await resolveLanguage({ phone, text, mediaType, restaurantId: botRestaurant(req) }) });
  } catch (error) { next(error); }
};

exports.setCustomerLanguage = async (req, res, next) => {
  try {
    const { phone, language } = req.body || {};
    const data = await setLanguage({ phone, language, restaurantId: req.admin.restaurantId });
    await recordAudit({ req, action: "customer.language_set", entity: "customer_language", entityId: String(phone || ""), before: null, after: data });
    res.json({ success: true, data });
  } catch (error) { next(error); }
};

// ---- Keyword lists (P4.3) ----
exports.listKeywords = async (req, res, next) => {
  try {
    const lists = await loadKeywordLists(botRestaurant(req));
    res.json({ success: true, data: Object.values(lists).sort((a, b) => a.key.localeCompare(b.key)) });
  } catch (error) { next(error); }
};

exports.saveKeywords = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const key = String(req.params.key || "").trim();
    const before = (await loadKeywordLists(restaurantId))[key];
    if (!before) throw new AppError("NOT_FOUND", { message: "This word list does not exist." });
    const fields = validateKeywordInput(req.body || {});
    const saved = await KeywordList.findOneAndUpdate({ restaurantId, key }, { $set: { ...fields, updatedBy: req.admin._id }, $setOnInsert: { restaurantId, key } }, { upsert: true, new: true }).lean();
    clearKeywordCache(restaurantId);
    await recordAudit({ req, action: "keywords.update", entity: "keyword_list", entityId: key, before: { words: before.words, active: before.active }, after: { words: saved.words, active: saved.active } });
    res.json({ success: true, data: saved });
  } catch (error) { next(error); }
};

// ---- Message templates (P4.2) ----
exports.listTemplates = async (req, res, next) => {
  try {
    const templates = await loadTemplates(botRestaurant(req));
    res.json({ success: true, data: Object.values(templates).sort((a, b) => a.key.localeCompare(b.key)) });
  } catch (error) { next(error); }
};

exports.saveTemplate = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const key = String(req.params.key || "").trim();
    const before = (await loadTemplates(restaurantId))[key];
    if (!before) throw new AppError("TEMPLATE_MISSING", { details: { key } });
    const fields = validateTemplateInput(req.body || {});
    const saved = await MessageTemplate.findOneAndUpdate(
      { restaurantId, key },
      { $set: { ...fields, updatedBy: req.admin._id }, $setOnInsert: { restaurantId, key, channel: before.channel, duty: before.duty, placeholders: before.placeholders || [] } },
      { upsert: true, new: true },
    ).lean();
    clearTemplateCache(restaurantId);
    await recordAudit({ req, action: "message_template.update", entity: "message_template", entityId: key, before: { texts: before.texts, active: before.active }, after: { texts: saved.texts, active: saved.active } });
    res.json({ success: true, data: saved });
  } catch (error) { next(error); }
};

// The bot asks for a finished text instead of holding any text itself.
exports.render = async (req, res, next) => {
  try {
    const { key, language, vars, phone } = req.body || {};
    const restaurantId = botRestaurant(req);
    const rendered = await renderMessage(String(key || ""), language, vars && typeof vars === "object" ? vars : {}, { restaurantId });
    // With a phone number the reply also carries the voice of the agent who owns this message's duty (step P4.10).
    const text = await applyAgentVoice(rendered.text, { restaurantId, phone, duty: rendered.duty, language: rendered.language });
    res.json({ success: true, data: { ...rendered, text } });
  } catch (error) { next(error); }
};
