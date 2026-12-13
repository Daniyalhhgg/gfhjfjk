const Chat = require("../models/Chat");
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const AgentRequest = require("../models/AgentRequest");
const BroadcastCampaign = require("../models/BroadcastCampaign");
const { getTimezone } = require("./hotelConfig");
const { zonedDayStart, addDays, dayKeyOf } = require("./dashboardMetrics");
const defaults = require("../config/navBadgeDefaults");

// One place works out the numbers on the sidebar (step P6.5), so a badge always means work waiting
// and never "everything we ever loaded in this browser".
// Every count has a written meaning, which the screen shows to a screen reader.
const MEANINGS = Object.freeze({
  chat: "conversations where the customer wrote last and nobody has answered",
  agentrequests: "customers waiting for a person",
  bookings: "payment proofs waiting to be checked",
  bookingsToday: "bookings for today that are still pending",
  broadcast: "campaigns that finished with failed messages",
});

// A conversation counts as unanswered when the newest message in it came from the customer.
const unansweredConversations = async (restaurantId, since) => {
  const rows = await Chat.aggregate([
    { $match: { restaurantId, createdAt: { $gte: since } } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: "$customerPhone", sender: { $first: "$sender" } } },
    { $match: { sender: "customer" } },
    { $count: "total" },
  ]);
  return rows.length ? rows[0].total : 0;
};

const getNavBadges = async (restaurantId) => {
  const timeZone = getTimezone(restaurantId);
  const today = dayKeyOf(new Date(), timeZone);
  const dayStart = new Date(zonedDayStart(today, timeZone));
  const dayEnd = new Date(zonedDayStart(addDays(today, 1), timeZone));
  const since = new Date(Date.now() - defaults.unansweredDays * 24 * 60 * 60 * 1000);

  const [chat, agentrequests, proofs, eventProofs, bookingsToday, broadcast] = await Promise.all([
    unansweredConversations(restaurantId, since),
    AgentRequest.countDocuments({ restaurantId, status: "open" }),
    Booking.countDocuments({ restaurantId, paymentStatus: { $in: defaults.proofStatuses } }),
    WeddingBooking.countDocuments({ restaurantId, paymentStatus: { $in: defaults.proofStatuses } }),
    Booking.countDocuments({ restaurantId, status: "pending", bookingDate: { $gte: dayStart, $lt: dayEnd } }),
    BroadcastCampaign.countDocuments({ restaurantId, status: "completed", "counts.failed": { $gt: 0 }, updatedAt: { $gte: since } }),
  ]);

  return {
    chat,
    agentrequests,
    bookings: proofs + eventProofs,
    bookingsToday,
    broadcast,
    meanings: MEANINGS,
    asOf: new Date(),
  };
};

module.exports = { getNavBadges, unansweredConversations, MEANINGS };
