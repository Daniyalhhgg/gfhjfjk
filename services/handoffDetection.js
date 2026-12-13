const CUSTOM_HANDOFF_KEYWORDS = require("../seeds/data/handoff-keywords.json");
const { wordsOf, matchedWords, peekKeywordLists } = require("./keywordService");

// Detects whether a customer's WhatsApp message clearly asks to talk to a real person (steps P4.3 and P8.6).
// Complaints, shouting or repeated messages are intentionally NOT treated as requests.
// Every word and phrase lives in the CRM: the "human_request" word list (Bot > Keywords) and the hand-off keywords
// page. Only the sentence shapes below stay in code, because they are logic, not words staff change.
const ENGLISH_SHAPES = [
  /\b(talk|speak|chat|connect)\b[^.!?]{0,25}\b(person|agent|someone|manager|human)\b/i,
  /\b(can|could|please|kindly)\b[^.?!]{0,35}\b(call|phone)\b/i,
  /\b(call|phone)\b[^.!?]{0,25}\b(me|back)\b/i,
  /\b(talk|speak)\b[^.!?]{0,20}\b(on|over|by)\s+(the\s+)?(phone|call)\b/i,
];

const normalise = (text) => String(text || "").toLowerCase().trim().replace(/\s+/g, " ");

// lists: the word lists from loadKeywordLists(restaurantId). A caller that cannot wait for the database gets the
// cached or starting lists instead, so detection never falls back to English alone.
exports.detectHumanRequest = (text, customWords = [], options = {}) => {
  const message = normalise(text);
  if (!message) return null;
  const includeBuiltIn = options.includeBuiltIn !== false;
  const includeCustom = options.includeCustom !== false;
  if (includeBuiltIn) {
    const lists = options.lists || peekKeywordLists(options.restaurantId);
    const fromList = matchedWords(message, wordsOf(lists, "human_request"));
    if (fromList.length) return { keyword: fromList[0], priority: "high" };
    const shape = ENGLISH_SHAPES.map((pattern) => message.match(pattern)).find(Boolean);
    if (shape) return { keyword: shape[0], priority: "high" };
  }
  const custom = includeCustom
    ? customWords.map(normalise).filter(Boolean).find((word) => message.includes(word))
    : null;
  return custom ? { keyword: custom, priority: "high" } : null;
};

exports.DEFAULT_CUSTOM_HANDOFF_KEYWORDS = CUSTOM_HANDOFF_KEYWORDS;
exports.DEFAULT_CUSTOM_HANDOFF_KEYWORDS_VERSION = 2;
