const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { botAuth, botOrAdminAuth } = require("../middleware/botAuth");
const controller = require("../controllers/botTextController");
const draftController = require("../controllers/botDraftController");

// Language, word lists and customer messages (steps P4.1 to P4.3).
const router = express.Router();

router.post("/language/resolve", botAuth, controller.resolve);
router.post("/language/set", auth, requirePermission("bot.edit"), controller.setCustomerLanguage);

router.get("/keywords", botOrAdminAuth, controller.listKeywords);
router.put("/keywords/:key", auth, requirePermission("bot.edit"), controller.saveKeywords);

router.get("/message-templates", botOrAdminAuth, controller.listTemplates);
router.put("/message-templates/:key", auth, requirePermission("bot.edit"), controller.saveTemplate);
router.post("/message-templates/render", botAuth, controller.render);

// Booking draft and child policy engine (step P4.11).
router.post("/bot/draft/update", botAuth, draftController.update);
router.post("/bot/check-reply", botAuth, draftController.checkReply);
router.post("/child-policy/simulate", auth, requirePermission("services.view"), draftController.simulate);

module.exports = router;
