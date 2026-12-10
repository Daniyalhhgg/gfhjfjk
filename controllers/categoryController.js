const Category = require("../models/Category");
const Menu = require("../models/Menu");
const AppError = require("../errors/AppError");
const { recordAudit } = require("../services/auditLog");
const { loadCategories, clearCategoryCache, validateCategoryInput } = require("../services/categoryService");

const snapshot = (category) => (category ? {
  name: category.name, kind: category.kind, active: category.active, advancePercent: category.advancePercent,
  timeSlots: (category.timeSlots || []).map((slot) => `${slot.startTime}-${slot.endTime}`),
} : null);

// Staff view: every service, including switched-off ones.
exports.listCategories = async (req, res, next) => {
  try {
    const list = await loadCategories(req.admin.restaurantId);
    res.json({ success: true, data: list });
  } catch (error) { next(error); }
};

// Bot and CRM dropdowns: only services that can be booked.
exports.listPublicCategories = async (req, res, next) => {
  try {
    const list = await loadCategories(req.restaurantId || req.admin?.restaurantId);
    res.json({ success: true, data: list.filter((item) => item.active !== false) });
  } catch (error) { next(error); }
};

exports.createCategory = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const others = await Category.find({ restaurantId }).select("name").lean();
    const fields = validateCategoryInput(req.body || {}, { others });
    const created = await Category.create({ ...fields, restaurantId, updatedBy: req.admin._id });
    // A new service starts with an empty menu card so it shows up in the menu editor straight away.
    await Menu.updateOne({ restaurantId, category: fields.name }, { $setOnInsert: { restaurantId, category: fields.name, title: fields.name, isActive: true } }, { upsert: true });
    clearCategoryCache(restaurantId);
    await recordAudit({ req, action: "service.create", entity: "service", entityId: created._id, before: null, after: snapshot(created) });
    res.status(201).json({ success: true, data: created });
  } catch (error) { next(error); }
};

exports.updateCategory = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const current = await Category.findOne({ _id: req.params.id, restaurantId });
    if (!current) throw new AppError("NOT_FOUND");
    const others = await Category.find({ restaurantId, _id: { $ne: current._id } }).select("name").lean();
    const fields = validateCategoryInput({ ...current.toObject(), ...req.body }, { others });
    const before = snapshot(current);
    // Bookings and menus already saved under the old name keep it, so a rename is refused. Add an alias instead.
    if (fields.name !== current.name) throw new AppError("SERVICE_INVALID", { message: "A service cannot be renamed. Add an alias or create a new service." });
    current.set({ ...fields, updatedBy: req.admin._id });
    await current.save();
    clearCategoryCache(restaurantId);
    await recordAudit({ req, action: "service.update", entity: "service", entityId: current._id, before, after: snapshot(current) });
    res.json({ success: true, data: current });
  } catch (error) { next(error); }
};

exports.setCategoryActive = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const current = await Category.findOne({ _id: req.params.id, restaurantId });
    if (!current) throw new AppError("NOT_FOUND");
    const before = snapshot(current);
    current.active = Boolean(req.body?.active);
    current.updatedBy = req.admin._id;
    await current.save();
    clearCategoryCache(restaurantId);
    await recordAudit({ req, action: current.active ? "service.activate" : "service.deactivate", entity: "service", entityId: current._id, before, after: snapshot(current) });
    res.json({ success: true, data: current });
  } catch (error) { next(error); }
};
