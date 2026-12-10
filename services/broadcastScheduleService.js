const BroadcastSchedule = require("../models/BroadcastSchedule");
const logger = require("../utils/logger");
const { computeNextBroadcastRun } = require("../utils/serverBroadcastSchedule");
const { createCampaign } = require("./broadcastCampaignService");

const POLL_INTERVAL_MS = 5000;
const CLAIM_LEASE_MS = 2 * 60 * 60 * 1000;
let timer = null;
let processing = false;

function scheduleDetails(job) {
  return {
    repeat: job.repeat,
    at: job.at,
    time: job.time,
    weekday: job.weekday,
    monthDay: job.monthDay,
    minute: job.minute,
  };
}

async function processOneDueSchedule() {
  const now = new Date();
  const job = await BroadcastSchedule.findOneAndUpdate({
    $or: [
      { status: "scheduled", nextRunAt: { $lte: now } },
      { status: "running", lockExpiresAt: { $lte: now } },
    ],
  }, {
    $set: { status: "running", lockExpiresAt: new Date(now.getTime() + CLAIM_LEASE_MS) },
  }, { returnDocument: 'after', sort: { nextRunAt: 1 } });
  if (!job) return false;

  try {
    // The scheduler only starts the campaign; the campaign worker sends it and writes the result back to this job.
    const campaign = await createCampaign({
      restaurantId: job.restaurantId, adminId: job.createdBy, source: "schedule", scheduleId: job._id,
      body: { category: job.category, item: job.item, message: job.message, imageUrl: job.imageUrl, videoUrl: job.videoUrl, audioUrl: job.audioUrl },
      io: require("../realtime/socket").getIO(),
    });
    // With a campaign, the campaign worker writes lastResult when it finishes (writing it here too could overwrite it).
    const noCustomers = campaign ? {} : { lastResult: "No matching customers" };
    const lastRunAt = new Date();
    const nextRunAt = job.repeat === "once" ? null : computeNextBroadcastRun(scheduleDetails(job), lastRunAt);
    await BroadcastSchedule.updateOne({ _id: job._id, status: "running" }, {
      $set: {
        status: nextRunAt ? "scheduled" : "completed",
        nextRunAt: nextRunAt || job.nextRunAt,
        lastRunAt,
        ...noCustomers,
        lastError: "",
        retryCount: 0,
        lockExpiresAt: null,
      },
    });
  } catch (error) {
    const retryCount = (job.retryCount || 0) + 1;
    const retryDelay = [60_000, 5 * 60_000, 15 * 60_000][retryCount - 1];
    const terminalFailure = retryCount >= 3;
    await BroadcastSchedule.updateOne({ _id: job._id, status: "running" }, {
      $set: {
        status: terminalFailure ? "failed" : "scheduled",
        nextRunAt: terminalFailure ? job.nextRunAt : new Date(Date.now() + retryDelay),
        lastRunAt: new Date(),
        lastResult: `Failed: ${String(error.message || error).slice(0, 400)}`,
        lastError: String(error.message || error).slice(0, 500),
        retryCount,
        lockExpiresAt: null,
      },
    });
    logger.error(`[BroadcastSchedule] Job ${job._id} failed:`, error.message);
  }
  return true;
}

async function pollDueSchedules() {
  if (processing) return;
  processing = true;
  try {
    while (await processOneDueSchedule()) {
      // Process due jobs serially to avoid overwhelming WhatsApp Cloud API.
    }
  } catch (error) {
    logger.error("[BroadcastSchedule] Poll failed:", error.message);
  } finally {
    processing = false;
  }
}

function startBroadcastScheduleWorker() {
  if (timer) return;
  timer = setInterval(pollDueSchedules, POLL_INTERVAL_MS);
  timer.unref?.();
  void pollDueSchedules();
  logger.debug("[BroadcastSchedule] Persistent broadcast scheduler started.");
}

module.exports = { startBroadcastScheduleWorker, pollDueSchedules, processOneDueSchedule };
