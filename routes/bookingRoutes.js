const express = require("express");
const router = express.Router();

const {
  getAllBookings,
  createBooking,
  getBookingById,
  createBookingFromWhatsApp,
  updateBookingStatus,
  updateBooking,
  confirmBooking,
  restoreBooking,
  capturePaymentScreenshot,
  confirmPaymentProof,
  declineAdvancePayment,
  getCustomerBookingContext,
  verifyPayment,
  checkInBooking,
  sendTodayBookingFollowUp,
} = require("../controllers/bookingController");

const auth = require("../middleware/auth");
const { botAuth, botOrAdminAuth } = require("../middleware/botAuth");

// ======================
// PUBLIC ROUTES (no auth) — n8n hits this
// ======================
router.post("/from-whatsapp", botOrAdminAuth, createBookingFromWhatsApp);
router.post("/payment-screenshot", botOrAdminAuth, capturePaymentScreenshot);
router.post("/confirm-payment-proof", botAuth, confirmPaymentProof);
router.post("/decline-advance", botAuth, declineAdvancePayment);
router.get("/customer-context", botOrAdminAuth, getCustomerBookingContext);
router.post("/:id/payment-screenshot", botOrAdminAuth, capturePaymentScreenshot);

// ======================
// PROTECTED ROUTES (auth required)
// ======================
router.patch("/:id/status", auth, updateBookingStatus); // Quick status update (confirm/cancel buttons)
router.patch("/:id/confirm", auth, confirmBooking);
router.patch("/:id/restore", auth, restoreBooking);
router.patch("/:id/verify-payment", auth, verifyPayment);
router.patch("/:id/check-in", auth, checkInBooking);
router.post("/:id/follow-up-message", auth, sendTodayBookingFollowUp);
router.put("/:id", auth, updateBooking);                // Full booking edit (CRM modal)
router.get("/:id", auth, getBookingById);
router.post("/", auth, createBooking);
router.get("/", auth, getAllBookings);

module.exports = router;
