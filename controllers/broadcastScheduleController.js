const mongoose = require("mongoose");
const logger = require("../utils/logger");
const { sendCaughtError } = require("../middleware/safeErrors");
const BroadcastSchedule = require("../models/BroadcastSchedule");
const { validateBroadcastSchedule } = require("../utils/serverBroadcastSchedule");
const { validateBroadcastScheduleCampaign } = require("./broadcastController");

function campaignPayload(body) {
  const media = [
    { type: "imageUrl", value: String(body.imageUrl || "").trim() },
    { type: "videoUrl", value: String(body.videoUrl || "").trim() },
    { type: "audioUrl", value: String(body.audioUrl || body.voiceUrl || "").trim() },
  ].filter((entry) => entry.value);
  const message = String(body.message || "").trim();
  const category = String(body.category || "").trim();
  if (body.consentConfirmed !== true) throw Object.assign(new Error("Confirm that the selected customers have opted in to receive WhatsApp offer messages."), { status: 400 });
  if (!category) throw Object.assign(new Error("A customer-interest category is required; broadcasts cannot target everyone."), { status: 400 });
  if (!message && !media.length) throw Object.assign(new Error("Enter a message or attach at least one media file."), { status: 400 });
  if (message.length > 1024) throw Object.assign(new Error("WhatsApp campaign text must be 1,024 characters or fewer."), { status: 400 });
  if (media.some((entry) => !/^https:\/\/\S+$/i.test(entry.value))) {
    throw Object.assign(new Error("Picture, video and voice links must use HTTPS."), { status: 400 });
  }
  return {
    category,
    item: String(body.item || "").trim(),
    message,
    imageUrl: String(body.imageUrl || "").trim(),
    videoUrl: String(body.videoUrl || "").trim(),
    audioUrl: String(body.audioUrl || body.voiceUrl || "").trim(),
  };
}

function sendError(req, res, error) {
  return sendCaughtError(req, res, error);
}

exports.listBroadcastSchedules = async (req, res) => {
  try {
    const jobs = await BroadcastSchedule.find({ restaurantId: req.admin.restaurantId }).sort({ nextRunAt: 1, createdAt: -1 }).lean();
    return res.json({ success: true, jobs });
  } catch (error) {
    logger.error("listBroadcastSchedules error:", error.message);
    return sendError(req, res, error);
  }
};

exports.createBroadcastSchedule = async (req, res) => {
  try {
    const campaign = campaignPayload(req.body);
    const audience = await validateBroadcastScheduleCampaign(req.admin.restaurantId, campaign);
    if (!audience.total) return res.status(400).json({ success: false, message: "No customers match this interest yet." });
    const schedule = validateBroadcastSchedule(req.body);
    const job = await BroadcastSchedule.create({
      ...campaign,
      ...schedule,
      createdBy: req.admin._id,
      restaurantId: req.admin.restaurantId,
    });
    return res.status(201).json({ success: true, job });
  } catch (error) {
    logger.error("createBroadcastSchedule error:", error.message);
    return sendError(req, res, error);
  }
};

exports.updateBroadcastSchedule = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid schedule ID." });
    const filter = { _id: req.params.id, restaurantId: req.admin.restaurantId };
    let update;
    if (req.body.action === "pause") {
      update = await BroadcastSchedule.findOneAndUpdate(
        { ...filter, status: "scheduled" },
        { $set: { status: "paused" } },
        { returnDocument: 'after' },
      );
    } else if (req.body.action === "resume") {
      const job = await BroadcastSchedule.findOne({ ...filter, status: "paused" });
      if (!job) return res.status(409).json({ success: false, message: "Only a paused broadcast can be resumed." });
      const nextRunAt = validateBroadcastSchedule({
        repeat: job.repeat, at: job.at, time: job.time, weekday: job.weekday,
        monthDay: job.monthDay, minute: job.minute,
      }).nextRunAt;
      if (job.repeat === "once" && nextRunAt <= new Date()) {
        return res.status(400).json({ success: false, message: "This one-time job is in the past. Create a new schedule." });
      }
      update = await BroadcastSchedule.findOneAndUpdate(
        { ...filter, status: "paused" },
        { $set: { status: "scheduled", nextRunAt } },
        { returnDocument: 'after' },
      );
    } else {
      return res.status(400).json({ success: false, message: "Action must be pause or resume." });
    }
    if (!update) return res.status(409).json({ success: false, message: "This broadcast changed state and cannot be updated." });
    return res.json({ success: true, job: update });
  } catch (error) {
    logger.error("updateBroadcastSchedule error:", error.message);
    return sendError(req, res, error);
  }
};

exports.runBroadcastScheduleNow = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid schedule ID." });
    const job = await BroadcastSchedule.findOneAndUpdate(
      { _id: req.params.id, restaurantId: req.admin.restaurantId, status: { $in: ["scheduled", "paused", "failed"] } },
      { $set: { status: "scheduled", nextRunAt: new Date(), retryCount: 0, lastError: "" } },
      { returnDocument: 'after' },
    );
    if (!job) return res.status(409).json({ success: false, message: "Scheduled broadcast was not found or is already running/completed." });
    return res.json({ success: true, job, message: "Broadcast queued to run now." });
  } catch (error) {
    logger.error("runBroadcastScheduleNow error:", error.message);
    return sendError(req, res, error);
  }
};

exports.deleteBroadcastSchedule = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid schedule ID." });
    const result = await BroadcastSchedule.deleteOne({
      _id: req.params.id,
      restaurantId: req.admin.restaurantId,
      status: { $ne: "running" },
    });
    if (!result.deletedCount) return res.status(404).json({ success: false, message: "Scheduled broadcast was not found or is currently sending." });
    return res.json({ success: true });
  } catch (error) {
    logger.error("deleteBroadcastSchedule error:", error.message);
    return sendError(req, res, error);
  }
};
