const mongoose = require("mongoose");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const agentDuties = require("../config/agentDuties");

// Which agent spoke to this customer last (step P4.10). It is kept so the next agent introduces itself once,
// instead of every message starting with an introduction.
const agentVoiceSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID },
  phone: { type: String, required: true, trim: true },
  lastDuty: { type: String, enum: agentDuties.DUTIES, required: true },
  lastAgentId: { type: String, default: "", trim: true, maxlength: 90 },
  updatedAt: { type: Date, default: Date.now },
}, { versionKey: false });

agentVoiceSchema.index({ restaurantId: 1, phone: 1 }, { unique: true });

module.exports = mongoose.models.AgentVoice || mongoose.model("AgentVoice", agentVoiceSchema);
