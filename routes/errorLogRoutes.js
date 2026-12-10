const express = require("express");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { botOrAdminAuth } = require("../middleware/botAuth");
const { listErrors, reportError } = require("../controllers/errorLogController");

const router = express.Router();
router.get("/", auth, requireRole("admin"), listErrors);
router.post("/report", botOrAdminAuth, reportError);

module.exports = router;
