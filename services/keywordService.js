const KeywordList = require("../models/KeywordList");
const AppError = require("../errors/AppError");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { DEFAULT_KEYWORD_LISTS } = require("../seeds/keywordSeed");

// Word lists staff edit on Bot > Keywords (step P4.3). Lists are cached for 60 seconds, so a word added in the CRM
// changes detection within a minute. Until the database answers, the built-in starting lists are used.
const CACHE_MS = 60 * 1000;
const LANGS = ["en", "roman", "ur"];
const cache = new Map(); // restaurantId -> { lists, loadedAt }

const normalizeWords = (value) => [...new Set((Array.isArray(value) ? value : [])
  .map((word) => String(word || "").trim().toLowerCase()).filter(Boolean))];

const asLists = (rows) => Object.fromEntries(rows.map((row) => [row.key, row]));
const defaults = () => asLists(DEFAULT_KEYWORD_LISTS.map((item) => ({ ...item, active: true })));

// Lists for code that cannot wait for the database: the cached lists, or the starting lists. A refresh starts in the background.
const peekKeywordLists = (restaurantId = DEFAULT_RESTAURANT_ID) => {
  const hit = cache.get(restaurantId);
  if (!hit || Date.now() - hit.loadedAt >= CACHE_MS) loadKeywordLists(restaurantId).catch(() => {});
  return hit?.lists || defaults();
};

const clearKeywordCache = (restaurantId) => { if (restaurantId) cache.delete(restaurantId); else cache.clear(); };

const loadKeywordLists = async (restaurantId = DEFAULT_RESTAURANT_ID) => {
  const hit = cache.get(restaurantId);
  if (hit && Date.now() - hit.loadedAt < CACHE_MS) return hit.lists;
  const rows = await KeywordList.find({ restaurantId }).lean();
  // A list missing from the database falls back to the starting list, so a fresh install still works.
  const lists = { ...defaults(), ...asLists(rows) };
  cache.set(restaurantId, { lists, loadedAt: Date.now() });
  return lists;
};

// All words of one list in one flat array (lower case). An inactive list has no words.
const wordsOf = (lists, key, languages = LANGS) => {
  const list = lists[key];
  if (!list || list.active === false) return [];
  return languages.flatMap((lang) => normalizeWords(list.words?.[lang]));
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// True when the text contains the word as a whole word. Works for Roman and Urdu script words.
const containsWord = (text, word) => {
  const source = String(text || "").toLowerCase();
  if (!word) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(word)}($|[^\\p{L}\\p{N}])`, "u").test(source);
};

const matchedWords = (text, words) => [...new Set(words.filter((word) => containsWord(text, word)))];

const validateKeywordInput = (body = {}) => {
  const words = {};
  for (const lang of LANGS) words[lang] = normalizeWords(body.words?.[lang]);
  const total = LANGS.reduce((sum, lang) => sum + words[lang].length, 0);
  if (total > 800) throw new AppError("KEYWORD_LIST_INVALID", { message: "A word list can hold at most 800 words." });
  if (LANGS.some((lang) => words[lang].some((word) => word.length > 80))) throw new AppError("KEYWORD_LIST_INVALID", { message: "A word or phrase can be at most 80 characters." });
  return { words, purpose: String(body.purpose || "").trim().slice(0, 240), active: body.active !== false };
};

module.exports = { peekKeywordLists, loadKeywordLists, clearKeywordCache, wordsOf, containsWord, matchedWords, normalizeWords, validateKeywordInput, LANGS };
