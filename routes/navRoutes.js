const express = require("express");
const auth = require("../middleware/auth");
const controller = require("../controllers/navController");

// The sidebar's own numbers (step P6.5).
const router = express.Router();
router.get("/badges", auth, controller.badges);

module.exports = router;
