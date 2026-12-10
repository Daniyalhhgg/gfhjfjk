const express = require("express");
const logger = require("../utils/logger");
const router = express.Router();

const auth = require("../middleware/auth");
const { botOrAdminAuth } = require("../middleware/botAuth");
const {
  checkHumanMode,
  toggleHumanMode,
  sendAgentReply,
  sendMediaMessage,
  uploadMiddleware,
} = require("../controllers/Humanmodecontroller");

logger.debug("✅ [humanModeRoutes] File loaded");

router.get("/check/:phone", botOrAdminAuth, checkHumanMode);
router.put("/toggle/:phone", auth, toggleHumanMode);
router.post("/reply", auth, sendAgentReply);
router.post("/send-media", auth, uploadMiddleware, sendMediaMessage);

logger.debug("✅ [humanModeRoutes] 4 routes registered under /api/human-mode");

module.exports = router;
