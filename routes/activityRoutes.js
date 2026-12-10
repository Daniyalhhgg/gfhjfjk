const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { listActivity } = require("../controllers/activityController");

// The history of changes (step P5.1). Read only.
const router = express.Router();
router.get("/", auth, requirePermission("activity.view"), listActivity);

module.exports = router;
