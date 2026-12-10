const Setting = require("../models/Setting");
const defaults = require("../config/broadcastDefaults");

// Broadcast limits: what staff saved in Settings, otherwise config/broadcastDefaults.js.
const pickNumber = (saved, fallback) => (Number.isFinite(Number(saved)) && saved !== null && saved !== undefined ? Number(saved) : fallback);

const mergeSettings = (stored) => withSaved(stored || {});

const withSaved = (saved) => ({
  ...defaults,
  sendDelayMs: pickNumber(saved.sendDelayMs, defaults.sendDelayMs),
  batchSize: pickNumber(saved.batchSize, defaults.batchSize),
  windowHours: pickNumber(saved.windowHours, defaults.windowHours),
  textMaxLength: pickNumber(saved.textMaxLength, defaults.textMaxLength),
  mediaMaxMb: Object.fromEntries(Object.keys(defaults.mediaMaxMb).map((type) => [type, pickNumber((saved.mediaMaxMb || {})[type], defaults.mediaMaxMb[type])])),
});

const getBroadcastSettings = async (restaurantId) => {
  const setting = await Setting.findOne({ restaurantId }).select("broadcast").lean();
  return mergeSettings(setting && setting.broadcast);
};

module.exports = { getBroadcastSettings, mergeSettings };
