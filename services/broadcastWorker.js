const logger = require("../utils/logger");
const { processNextCampaign } = require("./broadcastCampaignService");

// Starts the campaign worker: every few seconds it takes the oldest waiting campaign (or one whose server stopped midway)
// and sends it (step P7.2). It uses the database as its queue, so a restart continues where it stopped.
const POLL_INTERVAL_MS = 3000;
let timer = null;
let busy = false;

const ioOrNull = () => {
  try { return require("../realtime/socket").getIO(); } catch { return null; }
};

const tick = async () => {
  if (busy) return;
  busy = true;
  try {
    while (await processNextCampaign({ io: ioOrNull() })) {
      // One campaign at a time keeps the WhatsApp rate low.
    }
  } catch (error) {
    logger.error(`[Broadcast] Worker round failed: ${error.message}`);
  } finally {
    busy = false;
  }
};

const startBroadcastWorker = () => {
  if (timer) return;
  timer = setInterval(tick, POLL_INTERVAL_MS);
  if (timer.unref) timer.unref();
  void tick();
  logger.debug("[Broadcast] Campaign worker started.");
};

module.exports = { startBroadcastWorker, tick };
