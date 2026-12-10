const express = require("express");
const controller = require("../controllers/loyaltyController");
const { botOrAdminAuth } = require("../middleware/botAuth");

const router = express.Router();
router.get("/:phone", botOrAdminAuth, controller.getLoyalty);

module.exports = router;
