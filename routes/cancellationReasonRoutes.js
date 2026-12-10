const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const controller = require("../controllers/cancellationReasonController");

// The list of cancellation reasons (step P5.4). Mounted before /api/settings.
const router = express.Router();
router.get("/", auth, controller.list);
router.put("/", auth, requirePermission("services.edit"), controller.save);

module.exports = router;
