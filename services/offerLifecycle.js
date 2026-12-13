const Menu = require("../models/Menu");
const Booking = require("../models/Booking");
const logger = require("../utils/logger");
const defaults = require("../config/offerDefaults");
const offers = require("./offers");

// Keeps offers honest without anyone watching (step P3.8):
// an offer whose last day has passed is marked ended, and staff are told a day before an offer ends.
// The check is cheap but not free, so it runs at most once every few minutes.
let lastRunAt = 0;

const notify = async (io, data) => {
  try {
    const { publishDashboardNotification } = require("./dashboardNotificationService");
    await publishDashboardNotification({ app: { get: () => io } }, data);
  } catch (error) {
    logger.warn(`[Offers] Could not create the notification: ${error.message}`);
  }
};

// Returns what it did, so a test can check it without a database.
const runOfferLifecycle = async ({ io = null, now = new Date(), load, save } = {}) => {
  const menus = load ? await load() : await Menu.find({ "offers.0": { $exists: true } }).select("restaurantId category offers").lean();
  const ended = [];
  const ending = [];
  for (const menu of menus) {
    for (const offer of menu.offers || []) {
      const status = offers.statusOf(offer, now);
      if (status === "ended" && !offer.endedAt) {
        ended.push({ restaurantId: menu.restaurantId, category: menu.category, menuId: menu._id, offerId: offer._id, title: offer.title || "Offer" });
      } else if (status === "active" && offers.endingSoon([offer], now).length) {
        ending.push({ restaurantId: menu.restaurantId, category: menu.category, offerId: offer._id, title: offer.title || "Offer", endsAt: offer.validTo });
      }
    }
  }
  if (ended.length) {
    const writes = ended.map((item) => ({
      updateOne: { filter: { _id: item.menuId, "offers._id": item.offerId }, update: { $set: { "offers.$.endedAt": now, "offers.$.isActive": false } } },
    }));
    if (save) await save(writes); else await Menu.bulkWrite(writes);
  }
  // One notice per offer: the same sourceKey is never stored twice.
  for (const item of ended) {
    await notify(io, {
      restaurantId: item.restaurantId, sourceKey: `offer-ended:${item.offerId}`, type: "offer_ended",
      title: "An offer has ended", message: `${item.title} (${item.category}) has ended and is now in the offer history. Customers no longer see it.`,
      entityType: "offer", entityId: String(item.offerId),
    });
  }
  for (const item of ending) {
    await notify(io, {
      restaurantId: item.restaurantId, sourceKey: `offer-ending:${item.offerId}`, type: "offer_ending",
      title: "An offer ends within a day", message: `${item.title} (${item.category}) ends on its last day. Extend it or let it end.`,
      entityType: "offer", entityId: String(item.offerId),
    });
  }
  return { ended: ended.map((item) => String(item.offerId)), ending: ending.map((item) => String(item.offerId)) };
};

// Called from the automation loop; does nothing until the interval has passed.
const runOfferLifecycleIfDue = async (io, now = new Date()) => {
  if (now.getTime() - lastRunAt < defaults.lifecycleIntervalMs) return null;
  lastRunAt = now.getTime();
  try { return await runOfferLifecycle({ io, now }); } catch (error) { logger.error("[Offers] Lifecycle run failed:", error.message); return null; }
};

// How much each offer has been used, for the offers screen.
const offerUsage = async (restaurantId, offerIds) => {
  if (!offerIds.length) return new Map();
  const rows = await Booking.aggregate([
    { $match: { restaurantId, offerId: { $in: offerIds }, status: { $nin: ["cancelled", "no_show"] } } },
    { $group: { _id: "$offerId", bookings: { $sum: 1 }, revenue: { $sum: "$totalAmount" } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), { bookings: row.bookings, revenue: row.revenue }]));
};

module.exports = { runOfferLifecycle, runOfferLifecycleIfDue, offerUsage };
