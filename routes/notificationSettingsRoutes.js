const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { sendCaughtError } = require("../middleware/safeErrors");
const { readSettings, saveRoleDefaults, saveMine } = require("../services/notificationSettings");

const router = express.Router();

// Settings > Notifications (step P8.9).
router.get("/", auth, async (req, res) => {
  try { res.json({ success: true, data: await readSettings(req.admin) }); } catch (error) { sendCaughtError(req, res, error); }
});
// The admin's defaults per role and the escalation time.
router.put("/roles", auth, requirePermission("notifications.manage"), async (req, res) => {
  try { res.json({ success: true, data: await saveRoleDefaults(req.admin, req.body) }); } catch (error) { sendCaughtError(req, res, error); }
});
// The signed-in person's own choices.
router.put("/me", auth, async (req, res) => {
  try { res.json({ success: true, data: await saveMine(req.admin, req.body) }); } catch (error) { sendCaughtError(req, res, error); }
});

module.exports = router;
