const express = require("express");
const auth = require("../middleware/auth");
const controller = require("../controllers/corporateController");
const { botOrAdminAuth } = require("../middleware/botAuth");

const router = express.Router();

router.get("/questions", botOrAdminAuth, controller.getQuestions);
router.post("/enquiries/flow", botOrAdminAuth, controller.handleEnquiryFlow);
router.get("/venues/public", botOrAdminAuth, controller.getVenues);
router.get("/availability/public", botOrAdminAuth, controller.checkAvailability);
router.post("/availability/check", botOrAdminAuth, controller.checkAvailability);
router.get("/availability/suggest", botOrAdminAuth, controller.suggestDates);

router.get("/stages", auth, controller.getStages);
router.get("/venues", auth, controller.getVenues);
router.put("/venues/:hallId", auth, controller.updateVenue);
router.get("/availability/month", auth, controller.getHallMonth);
router.put("/availability", auth, controller.updateHallDate);
router.get("/bookings", auth, controller.getBookings);
router.post("/bookings", auth, controller.createBooking);
router.get("/bookings/:id", auth, controller.getBooking);
router.put("/bookings/:id", auth, controller.updateBooking);
router.patch("/bookings/:id/stage", auth, controller.updateStage);
router.patch("/bookings/:id/cancel", auth, controller.cancelBooking);
router.patch("/bookings/:id/restore", auth, controller.restoreBooking);
router.post("/bookings/:id/quotation", auth, controller.createQuotation);
router.patch("/bookings/:id/verify-payment", auth, controller.verifyPayment);
router.patch("/bookings/:id/confirm", auth, controller.confirmBooking);
router.patch("/bookings/:id/ai-replies/:replyId", auth, controller.reviewAiReply);

module.exports = router;
