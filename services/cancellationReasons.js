const Setting = require("../models/Setting");
const AppError = require("../errors/AppError");
const defaults = require("../seeds/data/cancellation-reasons.json");

// The reasons staff pick from when they cancel a booking (step P5.4). The hotel edits the list in the CRM;
// until it saves its own list the starting list from seeds/data/cancellation-reasons.json is used.
const MIN_LENGTH = 5;
const MIN_LETTERS = 3;
const MAX_LENGTH = 500;
const MAX_REASONS = 30;

const getReasons = async (restaurantId) => {
  const saved = await Setting.findOne({ restaurantId }).select("cancellationReasons").lean();
  return saved && Array.isArray(saved.cancellationReasons) && saved.cancellationReasons.length ? saved.cancellationReasons : defaults.reasons;
};

// Real text only: at least 5 characters and 3 letters, so "d" or "....." is refused. Letters of any alphabet count.
const validateReason = (value) => {
  const reason = String(value || "").trim();
  const letters = (reason.match(/\p{L}/gu) || []).length;
  if (reason.length < MIN_LENGTH || letters < MIN_LETTERS) throw new AppError("CANCELLATION_REASON_INVALID");
  if (reason.length > MAX_LENGTH) throw new AppError("CANCELLATION_REASON_INVALID", { message: `The reason can be at most ${MAX_LENGTH} characters.` });
  return reason;
};

const cleanList = (list) => {
  if (!Array.isArray(list) || !list.length || list.length > MAX_REASONS) throw new AppError("VALIDATION_FAILED", { message: `Give 1 to ${MAX_REASONS} reasons.` });
  const cleaned = list.map((item) => validateReason(item));
  return [...new Set(cleaned)];
};

const saveReasons = async (restaurantId, list) => {
  const cancellationReasons = cleanList(list);
  await Setting.findOneAndUpdate({ restaurantId }, { $set: { cancellationReasons } }, { upsert: true, setDefaultsOnInsert: true });
  return cancellationReasons;
};

module.exports = { getReasons, saveReasons, validateReason, MIN_LENGTH };
