const mongoose = require("mongoose");
const logger = require("../utils/logger");
const { sendCaughtError } = require("../middleware/safeErrors");
const DashboardNotification = require("../models/DashboardNotification");
const { publishDashboardNotification } = require("../services/dashboardNotificationService");
const { EVENT_CODES } = require("../config/notificationEvents");

exports.getNotifications = async (req, res) => {
  try {
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 100) : 50;
    // Notification centre filters (step P8.9): ?type=<event code>&state=unread|unacknowledged|acknowledged
    const filter = { restaurantId: req.admin.restaurantId };
    if (typeof req.query.type === "string" && EVENT_CODES.includes(req.query.type)) filter.type = req.query.type;
    if (req.query.state === "unread") filter.readAt = null;
    if (req.query.state === "unacknowledged") filter.acknowledgedAt = null;
    if (req.query.state === "acknowledged") filter.acknowledgedAt = { $ne: null };
    const [notifications, unreadCount] = await Promise.all([
      DashboardNotification.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      DashboardNotification.countDocuments({ restaurantId: req.admin.restaurantId, readAt: null }),
    ]);
    res.json({ success: true, data: notifications, unreadCount });
  } catch (error) {
    logger.error("getDashboardNotifications error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.markNotificationRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notification id." });
    }
    const notification = await DashboardNotification.findOneAndUpdate(
      { _id: req.params.id, restaurantId: req.admin.restaurantId, readAt: null },
      { $set: { readAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!notification) {
      const existing = await DashboardNotification.exists({ _id: req.params.id, restaurantId: req.admin.restaurantId });
      if (!existing) return res.status(404).json({ success: false, message: "Notification not found." });
      return res.json({ success: true, message: "Notification was already read." });
    }
    res.json({ success: true, data: notification });
  } catch (error) {
    logger.error("markDashboardNotificationRead error:", error);
    sendCaughtError(req, res, error);
  }
};

// Someone has taken care of it: the repeating sound stops for everyone and no escalation follows (step P8.9).
exports.acknowledgeNotification = async (req, res) => {
  try {
    const notification = await DashboardNotification.findOneAndUpdate(
      { _id: req.params.id, restaurantId: req.admin.restaurantId },
      { $set: { acknowledgedAt: new Date(), acknowledgedBy: { id: String(req.admin._id), name: req.admin.name || req.admin.email || "" }, readAt: new Date() } },
      { returnDocument: "after" }
    ).lean();
    if (!notification) return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Notification not found" });
    const io = req.app.get("io");
    if (io) io.to("chat-admins").emit("dashboard-notification-acknowledged", { id: String(notification._id), acknowledgedBy: notification.acknowledgedBy, acknowledgedAt: notification.acknowledgedAt });
    res.json({ success: true, data: notification });
  } catch (error) {
    logger.error("acknowledgeNotification error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.markAllNotificationsRead = async (req, res) => {
  try {
    await DashboardNotification.updateMany(
      { restaurantId: req.admin.restaurantId, readAt: null },
      { $set: { readAt: new Date() } }
    );
    res.json({ success: true });
  } catch (error) {
    logger.error("markAllDashboardNotificationsRead error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.createHandoffNotification = async (req, res) => {
  try {
    const { sourceKey, phone, name = "", message = "", type = "human_agent" } = req.body || {};
    if (typeof sourceKey !== "string" || !sourceKey.trim() || sourceKey.length > 200) {
      return res.status(400).json({ success: false, message: "A valid sourceKey is required." });
    }
    if (typeof phone !== "string" || !phone.trim() || phone.length > 80) {
      return res.status(400).json({ success: false, message: "A valid customer phone is required." });
    }
    if (!["human_agent", "customer_frustrated"].includes(type)) {
      return res.status(400).json({ success: false, message: "Unsupported customer alert type." });
    }
    if (typeof name !== "string" || typeof message !== "string") {
      return res.status(400).json({ success: false, message: "Customer name and message must be strings." });
    }

    const notification = await publishDashboardNotification(req, {
      restaurantId: req.admin.restaurantId,
      sourceKey: `handoff:${sourceKey.trim()}`,
      type,
      title: type === "human_agent" ? "Customer needs a human agent" : "Customer may need follow-up",
      message: `${name.trim() ? `${name.trim()} · ` : ""}+${phone.trim()}${message.trim() ? `: ${message.trim().slice(0, 800)}` : ""}`,
      entityType: "customer",
      entityId: phone.trim(),
    });
    res.status(201).json({ success: true, data: notification, duplicate: !notification });
  } catch (error) {
    logger.error("createHandoffDashboardNotification error:", error);
    sendCaughtError(req, res, error);
  }
};
