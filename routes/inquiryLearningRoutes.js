const express = require("express");
const auth = require("../middleware/auth");
const controller = require("../controllers/inquiryLearningController");
const { botAuth } = require("../middleware/botAuth");

const router = express.Router();

router.get("/public", botAuth, controller.getPublicLearningItems);
router.get("/", auth, controller.getLearningItems);
router.post("/", auth, controller.createLearningItem);
router.put("/:id", auth, controller.updateLearningItem);
router.delete("/:id", auth, controller.deleteLearningItem);

module.exports = router;
