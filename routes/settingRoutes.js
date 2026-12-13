const express = require("express");
const auth = require("../middleware/auth");
const { getLoyaltySettings, updateLoyaltySettings } = require("../controllers/loyaltyController");
const {
  getServiceClosures,
  getPublicServiceClosures,
  upsertServiceClosure,
  deleteServiceClosure,
} = require("../controllers/serviceClosureController");
const {
  getAgentPrompt,
  previewAgentPrompt,
  updateAgentPrompt,
  resetAgentPrompt,
  getPublicAgentPrompt,
} = require("../controllers/agentPromptController");
const { getRevenueHistory, getYesterdayRevenue, saveYesterdayRevenue } = require("../controllers/dailyRevenueController");
const { getAiAgentSettings, updateAiAgentSettings } = require("../controllers/aiAgentSettingsController");
const { getHotelInfo, saveHotelInfo, getPublicHotelInfo, getHotelSettings, saveHotelSettings } = require("../controllers/hotelInfoController");
const requireRole = require("../middleware/requireRole");
const requirePermission = require("../middleware/requirePermission");
const {
  getBookingPaymentPolicy,
  saveBookingPaymentPolicy,
  getPublicBookingPaymentPolicy,
} = require("../controllers/bookingPaymentPolicyController");
const { botAuth } = require("../middleware/botAuth");

const router = express.Router();
router.get("/hotel-info/public", botAuth, getPublicHotelInfo);
router.get("/booking-payment-policy/public", botAuth, getPublicBookingPaymentPolicy);
router.get("/agent-prompt/public", botAuth, getPublicAgentPrompt);
router.get("/service-closures/status", botAuth, getPublicServiceClosures);
router.get("/agent-prompt", auth, getAgentPrompt);
router.get("/agent-prompt/preview", auth, previewAgentPrompt);
router.put("/agent-prompt", auth, updateAgentPrompt);
router.post("/agent-prompt/reset", auth, resetAgentPrompt);
router.get("/ai-agents", auth, getAiAgentSettings);
router.put("/ai-agents", auth, updateAiAgentSettings);
router.get("/hotel-info", auth, getHotelInfo);
router.put("/hotel-info", auth, saveHotelInfo);
router.get("/hotel", auth, getHotelSettings);
router.put("/hotel", auth, requirePermission("hotel_settings.edit"), saveHotelSettings);
router.get("/booking-payment-policy", auth, getBookingPaymentPolicy);
router.put("/booking-payment-policy", auth, requirePermission("payment_policy.edit"), saveBookingPaymentPolicy);
router.get("/service-closures", auth, getServiceClosures);
router.post("/service-closures", auth, upsertServiceClosure);
router.delete("/service-closures/:date", auth, deleteServiceClosure);
router.get("/daily-revenue", auth, getRevenueHistory);
router.get("/daily-revenue/yesterday", auth, getYesterdayRevenue);
router.put("/daily-revenue/yesterday", auth, saveYesterdayRevenue);
router.get("/loyalty", auth, getLoyaltySettings);
router.put("/loyalty", auth, updateLoyaltySettings);

module.exports = router;
