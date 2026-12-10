// routes/webhookRoutes.js
const express = require("express");
const router = express.Router();

const { handleWhatsAppWebhook } = require("../controllers/webhookController");
const { botAuth } = require("../middleware/botAuth");

router.post("/live-event", botAuth, handleWhatsAppWebhook);

module.exports = router;
