// Stand-ins for the CRM data the n8n workflow reads, so the workflow Code nodes can be tested without n8n or a database.
const { DEFAULT_CATEGORIES } = require("../../seeds/categorySeed");
const { DEFAULT_KEYWORD_LISTS } = require("../../seeds/keywordSeed");
const { detectFromText } = require("../../services/languageService");

const lists = Object.fromEntries(DEFAULT_KEYWORD_LISTS.map((item) => [item.key, { ...item, active: true }]));

// What the node "Load services" returns (the seed services, as the public API lists them).
const SERVICES = { data: DEFAULT_CATEGORIES.map((category) => ({ ...category, isActive: true })) };

// What the node "Resolve customer language" returns for a message.
// Like the real service, an unclear message keeps the language of the earlier messages in the chat.
const languageFor = (text, recentChat = []) => {
  const messages = [text, ...recentChat.map((entry) => entry && entry.customerMessage)];
  for (const message of messages) {
    const found = detectFromText(String(message || ""), lists).language;
    if (found) return { data: { language: found } };
  }
  return { data: { language: "en" } };
};

// Adds the nodes the workflow reads in every Code node.
const withCommonNodes = (values) => ({
  "Load services": SERVICES,
  "Resolve customer language": languageFor(
    (values["Final customer message"] || {}).userMessage,
    ((values["Load customer bookings and payments"] || {}).data || {}).recentChat || [],
  ),
  ...values,
});

module.exports = { SERVICES, languageFor, withCommonNodes };
