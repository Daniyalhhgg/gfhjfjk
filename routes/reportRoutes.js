const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const controller = require("../controllers/reportController");

// Reports from the CRM's own history (step P5.5). Read only.
const router = express.Router();
router.get("/", auth, requirePermission("reports.view"), controller.list);
router.get("/:key", auth, requirePermission("reports.view"), controller.run);

module.exports = router;
