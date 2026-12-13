const AgentVoice = require("../models/AgentVoice");
const Setting = require("../models/Setting");
const agentTeam = require("./agentTeam");
const { DEFAULT_HANDOVER_STYLE } = require("../config/agentDuties");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { normalizePhone } = require("./languageService");
const logger = require("../utils/logger");

// Puts the right agent's voice on a customer message (step P4.10).
// In team_voice the agent taking over a duty introduces itself once; in single_voice nothing is added.
// The agent team is read once a minute, because every customer message asks for it.
const CACHE_MS = 60 * 1000;
const cache = new Map();

const clearVoiceCache = (restaurantId) => { if (restaurantId) cache.delete(restaurantId); else cache.clear(); };

const loadVoiceSettings = async (restaurantId = DEFAULT_RESTAURANT_ID) => {
  const hit = cache.get(restaurantId);
  if (hit && Date.now() - hit.loadedAt < CACHE_MS) return hit.value;
  const setting = await Setting.findOne({ restaurantId }).select("aiAgents agentHandoverStyle").lean();
  const value = { agents: (setting && setting.aiAgents) || [], style: (setting && setting.agentHandoverStyle) || DEFAULT_HANDOVER_STYLE };
  cache.set(restaurantId, { value, loadedAt: Date.now() });
  return value;
};

// Returns the text to send. The stored "last duty" is only written when the duty actually changes.
const applyAgentVoice = async (text, { restaurantId = DEFAULT_RESTAURANT_ID, phone, duty, language } = {}) => {
  const body = String(text || "");
  const key = normalizePhone(phone);
  if (!body.trim() || !key || !duty) return body;
  try {
    const { agents, style } = await loadVoiceSettings(restaurantId);
    const owner = agentTeam.ownerOf(agents, duty);
    const previous = await AgentVoice.findOne({ restaurantId, phone: key }).select("lastDuty").lean();
    const line = agentTeam.handOverLine({ agents, fromDuty: previous && previous.lastDuty, toDuty: duty, language, style });
    if (!previous || previous.lastDuty !== duty) {
      await AgentVoice.findOneAndUpdate(
        { restaurantId, phone: key },
        { $set: { lastDuty: duty, lastAgentId: owner ? String(owner.id || "") : "", updatedAt: new Date() }, $setOnInsert: { restaurantId, phone: key } },
        { upsert: true },
      );
    }
    return line ? `${line}\n${body}` : body;
  } catch (error) {
    // The customer must get their message even when the agent voice cannot be worked out.
    logger.warn("Agent voice could not be applied:", error.message);
    return body;
  }
};

module.exports = { applyAgentVoice, loadVoiceSettings, clearVoiceCache };
