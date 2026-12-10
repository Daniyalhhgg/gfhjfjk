const { createReplyGuard } = require("./replyGuardCore");
const { detectFromText } = require("./languageService");
const { peekKeywordLists } = require("./keywordService");
const data = require("../seeds/data/reply-guard.json");

const guard = createReplyGuard(data);

// The language the reply reads as when it clearly differs from the customer's language, or null. Unclear text is not a mismatch.
const replyLanguageMismatch = (text, expected, restaurantId) => {
  const { language } = detectFromText(String(text || ""), peekKeywordLists(restaurantId));
  return language && expected && language !== expected ? language : null;
};

module.exports = { evaluateReply: guard.evaluate, replyLanguageMismatch, replyGuardData: data };
