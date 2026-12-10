const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth"); // your existing auth middleware

const {
  getAvailability,
  getDateAvailability,
  getHiTeaSchedule,
  getSlotsByMonth,
  upsertSlot,
  bulkUpdateSlots,
  getPublicSlots,
  getUpcomingAvailability,
} = require("../controllers/slotController");
const { botOrAdminAuth } = require("../middleware/botAuth");

// =============================================
// PUBLIC (no auth) — WhatsApp bot / n8n uses this
// =============================================
router.get("/availability", botOrAdminAuth, getAvailability);
router.get("/availability/admin", auth, getAvailability);
router.get("/availability/date", botOrAdminAuth, getDateAvailability);
router.get("/availability/date/admin", auth, getDateAvailability);
router.get("/hitea-schedule", botOrAdminAuth, getHiTeaSchedule);
router.get("/hitea-schedule/admin", auth, getHiTeaSchedule);
router.get("/public", botOrAdminAuth, getPublicSlots);
router.get("/availability/upcoming", botOrAdminAuth, getUpcomingAvailability);

// =============================================
// PROTECTED — CRM manages category-specific calendars
// =============================================
router.get("/", auth, getSlotsByMonth);          // GET /api/slots?month=2025-06
router.put("/", auth, upsertSlot);               // PUT /api/slots  (single slot update)
router.put("/bulk", auth, bulkUpdateSlots);      // PUT /api/slots/bulk (day update)

module.exports = router;
