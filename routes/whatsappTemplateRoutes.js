const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const controller = require("../controllers/broadcastCampaignController");

const router = express.Router();

// The WhatsApp template library (step P7.6).
router.get("/", auth, requirePermission("bot.view"), controller.listTemplates);
router.post("/sync", auth, requirePermission("bot.edit"), controller.syncTemplates);
router.put("/:id", auth, requirePermission("bot.edit"), controller.updateTemplate);

module.exports = router;
