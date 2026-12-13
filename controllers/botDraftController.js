const BookingDraft = require("../models/BookingDraft");
const Menu = require("../models/Menu");
const Booking = require("../models/Booking");
const logger = require("../utils/logger");
const { resolveCategory } = require("../services/categoryService");
const { loadKeywordLists, wordsOf } = require("../services/keywordService");
const { getTimezone } = require("../services/hotelConfig");
const { updateDraft, parseEntries } = require("../services/bookingDraftService");
const { draftText } = require("../services/bookingQuoteText");
const { evaluateReply, replyLanguageMismatch } = require("../services/replyGuard");
const { recordError } = require("../services/errorEvents");
const { buildBrief } = require("../services/customerBrief");
const { buildQuote, bandsOf } = require("../services/childPricing");
const offerRules = require("../services/offers");

const todayInHotel = () => new Intl.DateTimeFormat("en-CA", { timeZone: getTimezone(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const pricingFor = (restaurantId) => async (service) => {
  const menu = await Menu.findOne({ restaurantId, category: service.name }).select("price childPolicy").lean();
  return { unitPrice: menu ? Number(menu.price) : NaN, childPolicy: menu?.childPolicy || null };
};

// The offer the customer named, taken from this service's own menu only (step P3.8).
const offerFinderFor = (restaurantId) => async (service, text) => {
  const menu = await Menu.findOne({ restaurantId, category: service.name }).select("offers").lean();
  return offerRules.findOffer(menu, { offerApplied: text, offerCode: text });
};

const offerRefusalFor = (restaurantId, customerPhone) => async (offer, guests) => {
  const customerRedemptions = Number(offer.perCustomerLimit) > 0
    ? await Booking.countDocuments({ restaurantId, customerPhone, offerId: offer._id, status: { $ne: "cancelled" } })
    : 0;
  return offerRules.unusableReason(offer, { guests, customerRedemptions });
};

// POST /api/bot/draft/update - the workflow sends what the customer said; the answer says what to ask next or the quote.
exports.update = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    const customerPhone = String(req.body?.phone || "").replace(/\D/g, "");
    if (!customerPhone) return res.status(400).json({ success: false, code: "PHONE_REQUIRED", message: "phone is required" });
    const lists = await loadKeywordLists(restaurantId);
    const deps = {
      restaurantId,
      customerPhone,
      getService: (text) => resolveCategory(text, restaurantId),
      getPricing: pricingFor(restaurantId),
      findOffer: offerFinderFor(restaurantId),
      offerRefusedReason: offerRefusalFor(restaurantId, customerPhone),
      applyOffer: offerRules.applyOffer,
      numberEntries: () => parseEntries(wordsOf(lists, "number_words")),
      today: todayInHotel,
      load: () => BookingDraft.findOne({ restaurantId, customerPhone }).lean(),
      save: (draft) => BookingDraft.updateOne({ restaurantId, customerPhone }, { $set: { ...draft, updatedAt: new Date() } }, { upsert: true }),
      clear: () => BookingDraft.deleteOne({ restaurantId, customerPhone }),
    };
    const result = await updateDraft(deps, req.body?.patch || {});
    // The wording comes from the message templates, in the customer's language.
    let text = "";
    try { text = await draftText(result, String(req.body?.language || ""), restaurantId, customerPhone); } catch (textError) { logger.warn("Draft text could not be written:", textError.message); }
    res.status(200).json({ success: true, ...result, text });
  } catch (error) {
    logger.error("Booking draft update failed:", error.message);
    res.status(500).json({ success: false, message: "Could not update the booking draft." });
  }
};

// POST /api/bot/check-reply - the same reply check the workflow runs, for tests and staff tools.
exports.checkReply = (req, res) => {
  const { text, language, facts, recentBotReplies } = req.body || {};
  if (typeof text !== "string" || !facts || typeof facts !== "object") {
    return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "text and facts are required" });
  }
  const wrongLanguage = replyLanguageMismatch(text, String(language || "en"));
  if (wrongLanguage) {
    logger.warn("REPLY_LANGUAGE_MISMATCH: expected", language, "but the reply reads as", wrongLanguage);
    recordError({ code: "REPLY_LANGUAGE_MISMATCH", restaurantId: req.restaurantId, route: "/api/bot/check-reply", detail: `Customer language ${language || "en"}, reply read as ${wrongLanguage}.` });
  }
  res.status(200).json({ success: true, languageMismatch: wrongLanguage ? { code: "REPLY_LANGUAGE_MISMATCH", replyLanguage: wrongLanguage } : null, ...evaluateReply({ text, language: String(language || "en"), facts, recentBotReplies: Array.isArray(recentBotReplies) ? recentBotReplies : [] }) });
};

// POST /api/child-policy/simulate - the CRM simulator: what the bot would quote for these guests.
exports.simulate = async (req, res) => {
  try {
    const restaurantId = req.admin?.restaurantId || req.restaurantId;
    const service = await resolveCategory(req.body?.category, restaurantId);
    if (!service) return res.status(404).json({ success: false, code: "SERVICE_UNKNOWN", message: "Unknown service." });
    const pricing = await pricingFor(restaurantId)(service);
    const quote = buildQuote({
      unitPrice: pricing.unitPrice,
      adults: Number(req.body?.adults),
      children: Array.isArray(req.body?.children) ? req.body.children : [],
      guardianAccompanied: req.body?.guardianAccompanied,
      policy: pricing.childPolicy,
    });
    res.status(200).json({ success: true, service: service.name, bands: bandsOf(pricing.childPolicy), quote });
  } catch (error) {
    logger.error("Child policy simulation failed:", error.message);
    res.status(500).json({ success: false, message: "Could not run the simulation." });
  }
};

// GET /api/bot/customer-brief?phone=  - everything the bot should know about this customer, in one call (step P4.7)
exports.customerBrief = async (req, res, next) => {
  try { res.json({ success: true, data: await buildBrief(req.restaurantId, req.query.phone) }); } catch (error) { next(error); }
};
