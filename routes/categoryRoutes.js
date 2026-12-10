const express = require("express");
const auth = require("../middleware/auth");
const requirePermission = require("../middleware/requirePermission");
const { botOrAdminAuth } = require("../middleware/botAuth");
const controller = require("../controllers/categoryController");

const router = express.Router();

router.get("/public", botOrAdminAuth, controller.listPublicCategories);
router.get("/", auth, requirePermission("services.view"), controller.listCategories);
router.post("/", auth, requirePermission("services.edit"), controller.createCategory);
router.put("/:id", auth, requirePermission("services.edit"), controller.updateCategory);
router.patch("/:id/active", auth, requirePermission("services.edit"), controller.setCategoryActive);

module.exports = router;
