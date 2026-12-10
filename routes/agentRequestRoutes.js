const express = require("express");
const auth = require("../middleware/auth");
const controller = require("../controllers/agentRequestController");
const supportSettings = require("../controllers/supportSettingsController");
const { botAuth } = require("../middleware/botAuth");

const router = express.Router();

// n8n (bot key): the bot hands a customer over to a person.
router.post("/from-whatsapp", botAuth, controller.createFromWhatsApp);
router.post("/information-needed", botAuth, controller.createInformationNeededAlert);
router.post("/evaluate", botAuth, supportSettings.evaluateHandoff);

// CRM (admin login).
router.get("/settings", auth, supportSettings.getSettings);
router.put("/settings", auth, supportSettings.saveSettings);
router.put("/settings/whatsapp-alert-numbers", auth, supportSettings.saveWhatsappAlertNumbers);
router.get("/", auth, controller.list);
router.get("/keywords", auth, controller.getKeywords);
router.put("/keywords", auth, controller.setKeywords);
router.delete("/resolved", auth, controller.clearResolved);
router.patch("/:id/take", auth, controller.take);
router.patch("/:id/resolve", auth, controller.resolve);
router.patch("/:id/reopen", auth, controller.reopen);
router.patch("/:id/seen", auth, controller.markSeen);
router.delete("/:id", auth, controller.remove);

module.exports = router;
