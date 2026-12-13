const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const AppError = require("../errors/AppError");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { DEFAULT_TEMPLATES } = require("../seeds/messageTemplateSeed");
const { getHotel } = require("./hotelConfig");
const { recordError } = require("./errorEvents");
const agentTeam = require("./agentTeam");

// Every customer-facing sentence comes from here (step P4.2). A missing translation uses the hotel's default language
// and is written to the Error Log, so staff see which text still needs a translation.
const CACHE_MS = 60 * 1000;
const LANGUAGES = ["en", "roman", "ur"];
const cache = new Map();

const clearTemplateCache = (restaurantId) => { if (restaurantId) cache.delete(restaurantId); else cache.clear(); };

const loadTemplates = async (restaurantId = DEFAULT_RESTAURANT_ID) => {
  const hit = cache.get(restaurantId);
  if (hit && Date.now() - hit.loadedAt < CACHE_MS) return hit.templates;
  const rows = await MessageTemplate.find({ restaurantId }).lean();
  const templates = Object.fromEntries(DEFAULT_TEMPLATES.map((item) => [item.key, { ...item, active: true }]));
  rows.forEach((row) => { templates[row.key] = row; });
  cache.set(restaurantId, { templates, loadedAt: Date.now() });
  return templates;
};

const fill = (text, vars) => String(text).replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, name) => (vars[name] === undefined || vars[name] === null ? "" : String(vars[name])));

// Returns the finished text. Throws TEMPLATE_MISSING when the key does not exist or is switched off.
const renderMessage = async (key, language, vars = {}, { restaurantId = DEFAULT_RESTAURANT_ID } = {}) => {
  const templates = await loadTemplates(restaurantId);
  const template = templates[key];
  if (!template || template.active === false) throw new AppError("TEMPLATE_MISSING", { details: { key } });
  const hotel = await getHotel(restaurantId);
  const wanted = LANGUAGES.includes(language) ? language : hotel.defaultLanguage;
  let used = wanted;
  let text = String(template.texts?.[wanted] || "").trim();
  if (!text) {
    const fallbackOrder = [hotel.defaultLanguage, "en", "roman", "ur"].filter((lang) => LANGUAGES.includes(lang));
    used = fallbackOrder.find((lang) => String(template.texts?.[lang] || "").trim());
    if (!used) throw new AppError("TEMPLATE_MISSING", { details: { key } });
    text = String(template.texts[used]).trim();
    recordError({ code: "TEMPLATE_TRANSLATION_MISSING", restaurantId, source: "templates", context: { key, wanted, used } });
  }
  // {{AGENT_NAME}} and {{AGENT_ROLE}} come from the agent who owns this template's duty (step P4.10).
  let agentValues = {};
  if (/\{\{\s*AGENT_(NAME|ROLE)\s*\}\}/.test(text)) {
    const setting = await Setting.findOne({ restaurantId }).select("aiAgents").lean();
    agentValues = agentTeam.agentVars(setting && setting.aiAgents, template.duty);
  }
  return { text: fill(text, { ...agentValues, ...vars }), language: used, key, duty: template.duty };
};

const validateTemplateInput = (body = {}) => {
  const texts = {};
  for (const lang of LANGUAGES) texts[lang] = String(body.texts?.[lang] ?? "").trim().slice(0, 2000);
  if (!texts.en && !texts.roman && !texts.ur) throw new AppError("TEMPLATE_INVALID", { message: "Write the message in at least one language." });
  return { texts, description: String(body.description || "").trim().slice(0, 240), active: body.active !== false };
};

module.exports = { loadTemplates, renderMessage, clearTemplateCache, validateTemplateInput, LANGUAGES };
