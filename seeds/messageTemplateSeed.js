// Starting customer messages (step P4.2). The text lives in seeds/data/message-templates.json, never in code.
// Only templates that do not exist yet are created; staff edits are never overwritten.
const MessageTemplate = require("../models/MessageTemplate");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const DEFAULT_TEMPLATES = require("./data/message-templates.json");

async function seedMessageTemplates(restaurantId = DEFAULT_RESTAURANT_ID) {
  for (const item of DEFAULT_TEMPLATES) {
    await MessageTemplate.updateOne({ restaurantId, key: item.key }, { $setOnInsert: { restaurantId, ...item, active: true } }, { upsert: true });
  }
}

module.exports = { DEFAULT_TEMPLATES, seedMessageTemplates };
