const { getNavBadges } = require("../services/navBadges");
const logger = require("../utils/logger");

// GET /api/nav/badges - the numbers beside the sidebar items (step P6.5).
// A failure must never break the sidebar, so it answers zeros instead of an error.
exports.badges = async (req, res) => {
  try {
    res.json({ success: true, data: await getNavBadges(req.admin.restaurantId) });
  } catch (error) {
    logger.warn("Sidebar badges could not be counted:", error.message);
    res.json({ success: true, data: { chat: 0, agentrequests: 0, bookings: 0, bookingsToday: 0, broadcast: 0, meanings: {}, asOf: new Date() } });
  }
};
