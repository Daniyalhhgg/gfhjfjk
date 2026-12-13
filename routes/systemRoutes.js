const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { sendCaughtError } = require("../middleware/safeErrors");
const { getSystemStatus } = require("../services/systemStatus");

const router = express.Router();

// Settings > System status (step P10.5). ?live=1 also tests the WhatsApp token with Meta.
router.get("/status", auth, requirePermission("system.view"), async (req, res) => {
  try {
    res.json({ success: true, data: await getSystemStatus(req.admin.restaurantId, { live: req.query.live === "1" }) });
  } catch (error) {
    sendCaughtError(req, res, error);
  }
});

module.exports = router;
