const CustomerProfile = require("../models/CustomerProfile");
const CustomerNote = require("../models/CustomerNote");
const AppError = require("../errors/AppError");
const { currentContext } = require("./activityContext");
const { normalizePhone } = require("./languageService");

const PREFERENCE_KEYS = ["diet", "children", "favouriteService", "preferredHall", "other"];
const MAX_TAGS = 20;
const NOTES_LIMIT = 100;

const phoneOf = (value) => {
  const phone = normalizePhone(value);
  if (!phone) throw new AppError("VALIDATION_FAILED", { message: "phone is required." });
  return phone;
};

const text = (value, max, field) => {
  if (typeof value !== "string") throw new AppError("VALIDATION_FAILED", { message: `${field} must be text.` });
  const clean = value.trim();
  if (clean.length > max) throw new AppError("VALIDATION_FAILED", { message: `${field} can be at most ${max} characters.` });
  return clean;
};

// Turns what the caller sent into the fields that may be saved. Anything unknown is ignored; wrong types are refused.
const cleanPatch = (patch = {}, source) => {
  const update = {};
  if (patch.displayName !== undefined) update.displayName = text(patch.displayName, 120, "displayName");
  if (patch.preferences !== undefined) {
    if (!patch.preferences || typeof patch.preferences !== "object" || Array.isArray(patch.preferences)) throw new AppError("VALIDATION_FAILED", { message: "preferences must be an object." });
    for (const key of PREFERENCE_KEYS) {
      if (patch.preferences[key] !== undefined) update[`preferences.${key}`] = text(patch.preferences[key], key === "other" ? 300 : 120, key);
    }
  }
  if (patch.tags !== undefined) {
    if (!Array.isArray(patch.tags) || patch.tags.length > MAX_TAGS) throw new AppError("VALIDATION_FAILED", { message: `tags must be a list of at most ${MAX_TAGS}.` });
    update.tags = [...new Set(patch.tags.map((tag) => text(tag, 40, "tag").toLowerCase()).filter(Boolean))];
  }
  if (patch.doNotContact !== undefined) {
    if (typeof patch.doNotContact !== "boolean") throw new AppError("VALIDATION_FAILED", { message: "doNotContact must be true or false." });
    update.doNotContact = patch.doNotContact;
  }
  if (patch.marketingConsent !== undefined) {
    if (typeof patch.marketingConsent !== "boolean") throw new AppError("VALIDATION_FAILED", { message: "marketingConsent must be true or false." });
    update["marketingConsent.value"] = patch.marketingConsent;
    update["marketingConsent.at"] = new Date();
    update["marketingConsent.source"] = source;
  }
  return update;
};

const emptyProfile = (restaurantId, phone) => ({
  restaurantId, phone, displayName: "", tags: [], doNotContact: false,
  preferences: Object.fromEntries(PREFERENCE_KEYS.map((key) => [key, ""])),
  marketingConsent: { value: false, at: null, source: "" },
});

const getProfile = async (restaurantId, phoneValue) => {
  const phone = phoneOf(phoneValue);
  return (await CustomerProfile.findOne({ restaurantId, phone }).lean()) || emptyProfile(restaurantId, phone);
};

// source: who is making the change (staff, bot). A customer who says "stop messages" is recorded by the bot.
const updateProfile = async (restaurantId, phoneValue, patch, source) => {
  const phone = phoneOf(phoneValue);
  const update = cleanPatch(patch, source);
  if (!Object.keys(update).length) throw new AppError("VALIDATION_FAILED", { message: "Nothing to update." });
  return CustomerProfile.findOneAndUpdate({ restaurantId, phone }, { $set: update, $setOnInsert: { restaurantId, phone } }, { upsert: true, new: true, runValidators: true }).lean();
};

const addNote = async (restaurantId, phoneValue, { text: body, visibility = "staff" } = {}) => {
  const phone = phoneOf(phoneValue);
  if (!CustomerNote.VISIBILITIES.includes(visibility)) throw new AppError("VALIDATION_FAILED", { message: "visibility must be staff or bot." });
  const clean = text(body, 1000, "text");
  if (!clean) throw new AppError("VALIDATION_FAILED", { message: "text is required." });
  const { actor } = currentContext();
  const note = await CustomerNote.create({ restaurantId, phone, text: clean, visibility, author: { type: actor.type === "customer" ? "system" : actor.type, id: actor.id, name: actor.name } });
  return note.toObject();
};

// Staff see every note. The bot only sees notes marked "bot".
const listNotes = async (restaurantId, phoneValue, { botOnly = false } = {}) => CustomerNote
  .find({ restaurantId, phone: phoneOf(phoneValue), ...(botOnly ? { visibility: "bot" } : {}) })
  .sort({ at: -1 }).limit(NOTES_LIMIT).lean();

const deleteNote = async (restaurantId, phoneValue, noteId) => {
  const removed = await CustomerNote.findOneAndDelete({ _id: noteId, restaurantId, phone: phoneOf(phoneValue) });
  if (!removed) throw new AppError("NOT_FOUND");
  return removed;
};

// What the bot may know about this customer: preferences, tags, consent and the notes marked for it. Staff-only notes never appear here.
const botView = async (restaurantId, phoneValue) => {
  const [profile, notes] = await Promise.all([getProfile(restaurantId, phoneValue), listNotes(restaurantId, phoneValue, { botOnly: true })]);
  return {
    displayName: profile.displayName, preferences: profile.preferences, tags: profile.tags,
    doNotContact: profile.doNotContact, marketingConsent: profile.marketingConsent.value,
    notes: notes.map((note) => ({ text: note.text, at: note.at })),
  };
};

module.exports = { getProfile, updateProfile, addNote, listNotes, deleteNote, botView, cleanPatch, PREFERENCE_KEYS };
