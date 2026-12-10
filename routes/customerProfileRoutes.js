const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const controller = require("../controllers/customerProfileController");

// A customer's profile and notes (step P5.2). The bot's own routes are in botTextRoutes.js.
const router = express.Router();

router.get("/:phone/profile", auth, requirePermission("customers.view"), controller.getProfile);
router.patch("/:phone/profile", auth, requirePermission("customers.edit"), controller.updateProfile);
router.get("/:phone/timeline", auth, requirePermission("customers.view"), controller.timeline);
router.get("/:phone/notes", auth, requirePermission("customers.view"), controller.listNotes);
router.post("/:phone/notes", auth, requirePermission("customers.edit"), controller.addNote);
router.delete("/:phone/notes/:noteId", auth, requirePermission("customers.edit"), controller.deleteNote);

module.exports = router;
