const service = require("../services/customerProfileService");
const { getTimeline } = require("../services/customerTimeline");

const hotel = (req) => req.restaurantId || req.admin.restaurantId;

// ---- CRM screens (signed-in staff) ----
exports.getProfile = async (req, res, next) => {
  try { res.json({ success: true, data: await service.getProfile(hotel(req), req.params.phone) }); } catch (error) { next(error); }
};

exports.updateProfile = async (req, res, next) => {
  try { res.json({ success: true, data: await service.updateProfile(hotel(req), req.params.phone, req.body, "staff") }); } catch (error) { next(error); }
};

exports.listNotes = async (req, res, next) => {
  try { res.json({ success: true, data: await service.listNotes(hotel(req), req.params.phone) }); } catch (error) { next(error); }
};

exports.addNote = async (req, res, next) => {
  try { res.status(201).json({ success: true, data: await service.addNote(hotel(req), req.params.phone, req.body) }); } catch (error) { next(error); }
};

exports.deleteNote = async (req, res, next) => {
  try { await service.deleteNote(hotel(req), req.params.phone, req.params.noteId); res.json({ success: true }); } catch (error) { next(error); }
};

exports.timeline = async (req, res, next) => {
  try {
    const { data, nextBefore } = await getTimeline(hotel(req), req.params.phone, { types: req.query.types, before: req.query.before, limit: req.query.limit });
    res.json({ success: true, data, nextBefore });
  } catch (error) { next(error); }
};

// ---- The WhatsApp bot ----
// POST /api/bot/customer/preferences  { phone, preferences?, tags?, doNotContact?, marketingConsent? }
exports.botUpdate = async (req, res, next) => {
  try {
    const { phone, ...patch } = req.body || {};
    delete patch.displayName;
    res.json({ success: true, data: await service.updateProfile(hotel(req), phone, patch, "bot") });
  } catch (error) { next(error); }
};

// GET /api/bot/customer/:phone  - the profile and the notes marked for the bot
exports.botView = async (req, res, next) => {
  try { res.json({ success: true, data: await service.botView(hotel(req), req.params.phone) }); } catch (error) { next(error); }
};
