const crypto = require("crypto");
const { getHotel, todayKey } = require("./hotelConfig");
const { loadCategories } = require("./categoryService");
const { getBookingPaymentPolicy } = require("./bookingPaymentPolicy");

// The stored AI prompt is a template (step P4.4). Hotel facts are filled in each time the bot asks for it, so changing
// the advance percentage or adding a service changes the next conversation without editing the prompt.
const LANGUAGE_LABELS = { en: "English", roman: "Roman Urdu", ur: "Urdu" };

const PLACEHOLDERS = Object.freeze([
  { name: "HOTEL_NAME", description: "The hotel name from Hotel Information." },
  { name: "ADVANCE_PERCENT", description: "The advance percentage from Booking and Payment Policy." },
  { name: "CURRENCY", description: "The currency symbol from Hotel Information." },
  { name: "CATEGORIES", description: "The services that can be booked now, separated by commas." },
  { name: "LANGUAGE", description: "The hotel's default customer language." },
  { name: "TODAY", description: "Today's date in the hotel's time zone." },
]);
const KNOWN = new Set(PLACEHOLDERS.map((item) => item.name));
const PATTERN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

const placeholdersIn = (content) => [...new Set([...String(content || "").matchAll(PATTERN)].map((match) => match[1]))];
const unknownPlaceholders = (content) => placeholdersIn(content).filter((name) => !KNOWN.has(name));

const fillPrompt = (content, values) => String(content || "").replace(PATTERN, (whole, name) => (
  Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : whole
));

// Live values for one hotel.
const loadPromptValues = async (restaurantId) => {
  const [hotel, categories, policy] = await Promise.all([
    getHotel(restaurantId),
    loadCategories(restaurantId),
    getBookingPaymentPolicy(restaurantId),
  ]);
  return {
    HOTEL_NAME: hotel.name,
    ADVANCE_PERCENT: policy.advancePercent,
    CURRENCY: hotel.currencySymbol || hotel.currency,
    CATEGORIES: categories.filter((item) => item.active !== false).map((item) => item.name).join(", "),
    LANGUAGE: LANGUAGE_LABELS[hotel.defaultLanguage] || LANGUAGE_LABELS.en,
    TODAY: todayKey(new Date(), hotel.timezone),
  };
};

// A prompt saved before it became a template has the facts written into the text. This block states the live facts
// again, marked authoritative, so such a prompt still follows the CRM.
const buildLiveFactsBlock = (values) => [
  "LIVE HOTEL FACTS (authoritative; override any conflicting hotel name, service list, currency or advance percentage written elsewhere in this prompt):",
  `Hotel: ${values.HOTEL_NAME}.`,
  `Services that can be booked now (use these exact names): ${values.CATEGORIES || "none"}.`,
  `Currency: ${values.CURRENCY}. Today's date: ${values.TODAY}.`,
].join("\n");

// The built-in prompt as it was before it became a template. A stored prompt that still equals it is upgraded to the
// new built-in prompt; a prompt staff changed is never replaced.
const LEGACY_DEFAULT_HASHES = Object.freeze([
  "77e7c91b27141e3a67d05e232a7ed5074b59453e662413a9db199ff5e46eff67",
  "1236eab3c616e280fbe4905a26f3921e2dd05225706aeb6a652519c0c96a893c",
  "6af03807c06729d3e14870ea045840c302750693b8bf5ba1a044301a621d8dd7",
]);
const isLegacyDefault = (content) => LEGACY_DEFAULT_HASHES.includes(crypto.createHash("sha256").update(String(content || "")).digest("hex"));

module.exports = { PLACEHOLDERS, placeholdersIn, unknownPlaceholders, fillPrompt, loadPromptValues, buildLiveFactsBlock, isLegacyDefault };
