const { wordsOf, matchedWords, peekKeywordLists } = require("./keywordService");
const { renderMessage } = require("./messageTemplates");

// Did the bot ask this customer for a payment proof recently, and what do we answer when we cannot read a picture?
// Every word comes from the CRM word lists ("send_request", "payment_proof_terms") and every sentence from the
// message templates (steps P4.2 and P4.3). Only the time window and the sentence shapes stay in code.
const PAYMENT_PROOF_REQUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const NEARBY = 120;

// Two words of the same message close to each other: "send ... screenshot" or "screenshot ... send".
const bothNearby = (text, first, second) => first.some((one) => second.some((two) => {
  const a = text.indexOf(one);
  const b = text.indexOf(two);
  return a >= 0 && b >= 0 && Math.abs(a - b) <= NEARBY;
}));

// lists: word lists from loadKeywordLists. Without them the cached or starting lists are used.
const isRecentPaymentProofRequest = (message, createdAt, now = Date.now(), options = {}) => {
  const timestamp = new Date(createdAt).getTime();
  if (!message || !Number.isFinite(timestamp) || timestamp > now) return false;
  if (now - timestamp > PAYMENT_PROOF_REQUEST_WINDOW_MS) return false;

  const text = String(message).toLowerCase();
  const lists = options.lists || peekKeywordLists(options.restaurantId);
  const sendWords = matchedWords(text, wordsOf(lists, "send_request"));
  const proofWords = matchedWords(text, wordsOf(lists, "payment_proof_terms"));
  if (sendWords.length && proofWords.length && bothNearby(text, sendWords, proofWords)) return true;

  // "the booking is confirmed once the payment is received" also counts as asking for the proof.
  const received = matchedWords(text, wordsOf(lists, "proof_received_words"));
  const confirms = matchedWords(text, wordsOf(lists, "booking_confirm_words"));
  return Boolean(proofWords.length && received.length && confirms.length);
};

// What the customer hears when the bot cannot read what they sent. The wording lives in the message templates.
const mediaUnreadableReply = async (language, mediaType, humanSupportAvailable = false, options = {}) => {
  const kind = mediaType === "image" ? "image" : "file";
  const key = `media_unreadable_${kind}_${humanSupportAvailable ? "support" : "no_support"}`;
  const rendered = await renderMessage(key, language, {}, { restaurantId: options.restaurantId });
  return rendered.text;
};

module.exports = { isRecentPaymentProofRequest, mediaUnreadableReply, PAYMENT_PROOF_REQUEST_WINDOW_MS };
