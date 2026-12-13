const express = require("express");
const auth = require("../middleware/auth");
const { botAuth } = require("../middleware/botAuth");
const controller = require("../controllers/whatsappDeliveryController");

// Delivery statuses from WhatsApp (step P7.9). The workflow posts them; staff read them.
const router = express.Router();

router.post("/delivery-status", botAuth, controller.receiveStatuses);
router.get("/deliveries", auth, controller.listDeliveries);

module.exports = router;
