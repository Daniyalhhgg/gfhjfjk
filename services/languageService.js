const CustomerLanguage = require("../models/CustomerLanguage");
const AppError = require("../errors/AppError");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { getHotel } = require("./hotelConfig");
const { loadKeywordLists, peekKeywordLists, wordsOf, matchedWords } = require("./keywordService");

// One place decides which language a customer is talking in (step P4.1). The answer is stored per phone number, so
// a short reply ("ok", "7"), a date, an emoji, a photo or a voice note never flips the language.
const LANGUAGES = ["en", "roman", "ur"];
// Urdu is written in the Arabic script.
const URDU_SCRIPT = /\p{Script=Arabic}/u;
const MIN_ENGLISH_WORDS = 3;
const MIN_MARKERS = 2;

const normalizePhone = (phone) => String(phone || "").replace(/\D/g, "");

// Reads only the text. Returns { language, reason } or { language: null, reason: "ambiguous" }.
const detectFromText = (text, lists) => {
  const source = String(text || "").trim();
  if (!source) return { language: null, reason: "no_text" };

  // An explicit request wins. Roman is checked before Urdu because "roman urdu mein" contains "urdu mein".
  for (const [key, language] of [["language_request_roman", "roman"], ["language_request_ur", "ur"], ["language_request_en", "en"]]) {
    if (matchedWords(source, wordsOf(lists, key)).length) return { language, reason: "request", explicit: true };
  }

  if (URDU_SCRIPT.test(source)) return { language: "ur", reason: "urdu_script" };

  const romanHits = matchedWords(source, wordsOf(lists, "roman_urdu_strong"));
  const tokens = source.toLowerCase().match(/[a-z']+/g) || [];
  const englishHits = tokens.length >= MIN_ENGLISH_WORDS ? matchedWords(source, wordsOf(lists, "english_markers")) : [];

  const romanOk = romanHits.length >= MIN_MARKERS;
  const englishOk = englishHits.length >= MIN_MARKERS;
  if (romanOk && (!englishOk || romanHits.length >= englishHits.length)) return { language: "roman", reason: "roman_words" };
  if (englishOk) return { language: "en", reason: "english_sentence" };
  return { language: null, reason: "ambiguous" };
};

const readStored = async (restaurantId, phone) => CustomerLanguage.findOne({ restaurantId, phone }).lean();

const store = async (restaurantId, phone, language, languageSource) => CustomerLanguage.findOneAndUpdate(
  { restaurantId, phone },
  { $set: { language, languageSource, languageUpdatedAt: new Date() }, $setOnInsert: { restaurantId, phone } },
  { upsert: true, new: true },
).lean();

// Decides the language for one incoming message and remembers it.
const resolveLanguage = async ({ phone, text = "", mediaType = "text", restaurantId = DEFAULT_RESTAURANT_ID } = {}) => {
  const key = normalizePhone(phone);
  if (!key) throw new AppError("VALIDATION_FAILED", { message: "phone is required." });
  const stored = await readStored(restaurantId, key);
  const hotel = await getHotel(restaurantId);
  const fallback = LANGUAGES.includes(hotel.defaultLanguage) ? hotel.defaultLanguage : "en";

  // Photos, voice notes and other media carry no text to judge, so the stored language stays.
  const detection = mediaType && mediaType !== "text" ? { language: null, reason: "media" } : detectFromText(text, await loadKeywordLists(restaurantId));

  if (detection.explicit) {
    const saved = await store(restaurantId, key, detection.language, "customer_request");
    return { language: saved.language, source: "customer_request", changed: stored?.language !== saved.language, reason: detection.reason };
  }
  // A language the customer asked for, or staff set, stays until they change it.
  if (stored && ["customer_request", "staff"].includes(stored.languageSource)) {
    return { language: stored.language, source: stored.languageSource, changed: false, reason: "sticky" };
  }
  if (detection.language) {
    const saved = await store(restaurantId, key, detection.language, "detected");
    return { language: saved.language, source: "detected", changed: stored?.language !== saved.language, reason: detection.reason };
  }
  if (stored) return { language: stored.language, source: stored.languageSource, changed: false, reason: detection.reason };
  const saved = await store(restaurantId, key, fallback, "default");
  return { language: saved.language, source: "default", changed: true, reason: detection.reason };
};

// Staff pick a language on the chat screen.
const setLanguage = async ({ phone, language, restaurantId = DEFAULT_RESTAURANT_ID }) => {
  const key = normalizePhone(phone);
  if (!key) throw new AppError("VALIDATION_FAILED", { message: "phone is required." });
  if (!LANGUAGES.includes(language)) throw new AppError("LANGUAGE_INVALID");
  const saved = await store(restaurantId, key, language, "staff");
  return { language: saved.language, source: "staff" };
};

// For code that answers at once: the language of one text with the staff-edited word lists, or the fallback when the
// text does not say (a short reply keeps the language the customer already used).
const detectLanguageNow = (text, fallback = "en", restaurantId = DEFAULT_RESTAURANT_ID) => {
  const { language } = detectFromText(text, peekKeywordLists(restaurantId));
  return language || fallback || "en";
};

module.exports = { LANGUAGES, detectLanguageNow, detectFromText, resolveLanguage, setLanguage, normalizePhone };
