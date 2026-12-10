const mongoose = require("mongoose");
const { activityPlugin } = require("../services/activityLog");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

// Word lists the bot logic uses (step P4.3). Staff edit them on Bot > Keywords; nothing in code holds the words.
const wordsSchema = new mongoose.Schema({
  en: { type: [String], default: [] },
  roman: { type: [String], default: [] },
  ur: { type: [String], default: [] },
}, { _id: false });

const keywordListSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, default: DEFAULT_RESTAURANT_ID, index: true },
  key: { type: String, required: true, trim: true, maxlength: 60 },
  purpose: { type: String, default: "", trim: true, maxlength: 240 },
  words: { type: wordsSchema, default: () => ({}) },
  active: { type: Boolean, default: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });

keywordListSchema.index({ restaurantId: 1, key: 1 }, { unique: true });

keywordListSchema.plugin(activityPlugin, { entity: "keyword_list" });

module.exports = mongoose.models.KeywordList || mongoose.model("KeywordList", keywordListSchema);
