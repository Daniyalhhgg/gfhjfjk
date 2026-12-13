const Menu = require("../models/Menu");
const BookingDraft = require("../models/BookingDraft");
const offers = require("./offers");
const { getTimezone } = require("./hotelConfig");
const { normalizePhone } = require("./languageService");

// Extra context blocks the CRM adds to the prompt (step P4.13). Only facts the workflow does not already send go here,
// so the AI never sees the same thing twice: the workflow sends the menu, availability, closures and the booking history.
const CACHE_MS = 30 * 1000;
const offerCache = new Map();

const clearPromptContextCache = (restaurantId) => { if (restaurantId) offerCache.delete(restaurantId); else offerCache.clear(); };

const ruleText = (offer) => {
  const unit = offer.appliesTo === "per_booking" ? "per booking" : "per person";
  if (offer.type === "percent") return `${offer.value}% off`;
  if (offer.type === "fixed_off") return `${offer.value} off ${unit}`;
  if (offer.type === "fixed_price") return `price ${offer.value} ${unit}`;
  return "text only, no price change";
};

const offerLine = (menu, offer, timeZone) => {
  const head = `${menu.category} | ${offer.title || "Offer"}${offer.code ? ` (code ${offer.code})` : ""}`;
  const conditions = [
    ruleText(offer),
    offer.minGuests ? `from ${offer.minGuests} guests` : "",
    offer.validTo ? `last day ${offers.dayKey(offer.validTo, timeZone)}` : "",
  ].filter(Boolean).join(", ");
  return `${head} - ${conditions}`;
};

// Every offer a customer can still book today, with the conditions, so the bot can say what an offer needs.
const offersBlock = async (restaurantId, { now = new Date(), load } = {}) => {
  const hit = offerCache.get(restaurantId);
  if (!load && hit && Date.now() - hit.loadedAt < CACHE_MS) return hit.value;
  const timeZone = getTimezone(restaurantId);
  const menus = load ? await load() : await Menu.find({ restaurantId, "offers.0": { $exists: true } }).select("category offers").lean();
  const lines = [];
  for (const menu of menus) for (const offer of offers.activeOffers(menu, now, timeZone)) lines.push(offerLine(menu, offer, timeZone));
  const value = lines.length ? [
    "<offers>",
    "Offers a customer can book today, with their conditions:",
    ...lines,
    "Say the conditions as they are written here. Never work out an offer price yourself: the server gives the total.",
    "</offers>",
  ].join("\n") : "";
  if (!load) offerCache.set(restaurantId, { value, loadedAt: Date.now() });
  return value;
};

// The booking the customer is in the middle of, so the bot does not ask again what the server already knows.
const draftBlock = async (restaurantId, phone, { load } = {}) => {
  const key = normalizePhone(phone);
  if (!key) return "";
  const draft = load ? await load() : await BookingDraft.findOne({ restaurantId, customerPhone: key }).select("category date slot adults children childrenAnswered guardianAccompanied status quote updatedAt").lean();
  if (!draft) return "";
  return [
    "<booking_draft>",
    "What the server already has for this customer's booking. Ask only for what is missing.",
    JSON.stringify({
      service: draft.category || null, date: draft.date || null, slot: draft.slot || null,
      adults: draft.adults, children: draft.children, childrenAnswered: draft.childrenAnswered,
      guardianAccompanied: draft.guardianAccompanied, status: draft.status,
      total: draft.quote && draft.quote.total !== undefined ? draft.quote.total : null,
    }),
    "</booking_draft>",
  ].join("\n");
};

module.exports = { offersBlock, draftBlock, clearPromptContextCache, offerLine };
