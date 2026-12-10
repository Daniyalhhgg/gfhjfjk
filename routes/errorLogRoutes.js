const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { botOrAdminAuth } = require("../middleware/botAuth");
const { listErrors, reportError } = require("../controllers/errorLogController");

const router = express.Router();
router.get("/", auth, requirePermission("error_log.view"), listErrors);
router.post("/report", botOrAdminAuth, reportError);

module.exports = router;
