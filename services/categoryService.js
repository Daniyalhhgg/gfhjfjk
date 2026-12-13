// Services (categories) the hotel sells: one place to list them, find one by name or alias, check a booking is for a
// real and active service, and read its time slots (steps P3.1, P3.2, P3.4).
// The list is cached for CACHE_MS and cleared whenever staff save a service. Until the first seed has run, the built-in
// starting list is used so the system keeps working during the migration.
const Category = require("../models/Category");
const AppError = require("../errors/AppError");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const { DEFAULT_CATEGORIES } = require("../seeds/categorySeed");

const CACHE_MS = 60 * 1000;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const cache = new Map(); // restaurantId -> { list, loadedAt, loading }

const defaultList = () => DEFAULT_CATEGORIES.map((item) => ({ ...item, active: true, mediaEnabled: true, fromDefaults: true }));
const norm = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
const toMinutes = (time) => { const [h, m] = String(time).split(":").map(Number); return h * 60 + m; };

async function loadCategories(restaurantId = DEFAULT_RESTAURANT_ID) {
  const entry = cache.get(restaurantId);
  if (entry?.list && Date.now() - entry.loadedAt < CACHE_MS) return entry.list;
  if (entry?.loading) return entry.loading;
  const loading = Category.find({ restaurantId }).sort({ sortOrder: 1, name: 1 }).lean()
    .then((rows) => {
      const list = rows.length ? rows : defaultList();
      cache.set(restaurantId, { list, loadedAt: Date.now(), loading: null });
      return list;
    })
    .catch((error) => { cache.delete(restaurantId); throw error; });
  cache.set(restaurantId, { ...(entry || {}), loading });
  return loading;
}

// Same list without waiting, for code that cannot be async. Uses what is cached, or the built-in list before the first load.
const peekCategories = (restaurantId = DEFAULT_RESTAURANT_ID) => cache.get(restaurantId)?.list || defaultList();

const clearCategoryCache = (restaurantId) => { if (restaurantId) cache.delete(restaurantId); else cache.clear(); };

const namesOf = (category) => [category.name, ...(category.aliases?.en || []), ...(category.aliases?.roman || []), ...(category.aliases?.ur || [])]
  .map(norm).filter(Boolean);

// Exact name or alias first. Otherwise the longest alias found inside the text wins ("hi tea buffet for 10" -> Hi-Tea).
function matchCategory(list, text) {
  const wanted = norm(text);
  if (!wanted) return null;
  const exact = list.find((category) => namesOf(category).includes(wanted));
  if (exact) return exact;
  let best = null;
  let bestLength = 0;
  for (const category of list) {
    for (const name of namesOf(category)) {
      if (name.length >= 3 && wanted.includes(name) && name.length > bestLength) { best = category; bestLength = name.length; }
    }
  }
  return best;
}

const resolveCategorySync = (text, restaurantId) => matchCategory(peekCategories(restaurantId), text)?.name || null;

async function resolveCategory(text, restaurantId) {
  return matchCategory(await loadCategories(restaurantId), text) || null;
}

// Throws SERVICE_UNKNOWN when there is no such service and SERVICE_INACTIVE when it is switched off.
async function assertValid(text, { restaurantId, requireActive = true } = {}) {
  const category = await resolveCategory(text, restaurantId);
  if (!category) throw new AppError("SERVICE_UNKNOWN", { details: { category: String(text || "") } });
  if (requireActive && category.active === false) throw new AppError("SERVICE_INACTIVE", { details: { category: category.name } });
  return category;
}

// Same check as assertValid, but returns the problem instead of throwing, for handlers that answer with res.status().
async function findServiceProblem(text, { restaurantId } = {}) {
  if (!String(text || "").trim()) return null;
  try { await assertValid(text, { restaurantId }); return null; } catch (error) { if (error instanceof AppError) return error; throw error; }
}

async function isKnownCategory(text, restaurantId) {
  if (!String(text || "").trim()) return true;
  return Boolean(await resolveCategory(text, restaurantId));
}

// The menu editor type of a service ("wedding", "rooms", "corporate", ...). Code decides what a service may hold by this
// type, never by the service's name, so staff can rename a service. A record saved before the type existed takes the
// type of the built-in service with the same name, otherwise "standard".
function templateOf(category) {
  if (!category) return null;
  if (category.template) return category.template;
  const base = DEFAULT_CATEGORIES.find((item) => norm(item.name) === norm(category.name));
  return base?.template || "standard";
}

// A service found by its exact name only (no aliases, no partial match), so a stored name is never read as another service.
const findByExactName = (list, name) => (list || []).find((category) => norm(category.name) === norm(name) && norm(name)) || null;

const templateOfNameSync = (name, restaurantId) => templateOf(findByExactName(peekCategories(restaurantId), name));

// The hotel's service that uses an editor type, e.g. its wedding service. An active one wins; null when there is none.
const pickByTemplate = (list, template) =>
  (list || []).find((category) => category.active !== false && templateOf(category) === template) ||
  (list || []).find((category) => templateOf(category) === template) || null;

const serviceForTemplateSync = (template, restaurantId) => pickByTemplate(peekCategories(restaurantId), template);
async function serviceForTemplate(template, restaurantId) {
  return pickByTemplate(await loadCategories(restaurantId), template);
}

// The calendar key a service books under: an older key kept in slotKey (the wedding service books halls under its own
// key), else its name. A record saved before slotKey existed takes the key of the built-in service with the same name.
function slotKeyOf(category) {
  if (!category) return "";
  if (category.slotKey) return category.slotKey;
  const base = DEFAULT_CATEGORIES.find((item) => norm(item.name) === norm(category.name));
  return base?.slotKey || category.name;
}

// The service whose calendar key is this key but whose name is different, e.g. a booking saved under the wedding
// service's calendar key. Null when the key is already a service name or belongs to no service.
const serviceForSlotKeySync = (key, restaurantId) => {
  const wanted = norm(key);
  if (!wanted) return null;
  return peekCategories(restaurantId).find((category) => norm(slotKeyOf(category)) === wanted && norm(category.name) !== wanted) || null;
};

// The hotel's service of a kind ("room", "event", ...), active first.
const serviceOfKindSync = (kind, restaurantId) => {
  const list = peekCategories(restaurantId);
  return list.find((category) => category.active !== false && category.kind === kind) || list.find((category) => category.kind === kind) || null;
};

// The time windows of a service, or null when the service has none saved.
function timeSlotsFor(name, restaurantId) {
  const category = matchCategory(peekCategories(restaurantId), name);
  if (!category || category.fromDefaults) return null;
  if (category.timeSlots?.length) return category.timeSlots.map(({ label, startTime, endTime }) => ({ label, startTime, endTime }));
  // A service added in the CRM with no windows has none. Only the starting services keep the old built-in windows.
  return DEFAULT_CATEGORIES.some((item) => item.name === category.name) ? null : [];
}

// Checks and cleans what staff typed on the Services form. Returns the fields to save.
function validateCategoryInput(body, { others = [] } = {}) {
  const problems = [];
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const name = text(body.name);
  if (!name) problems.push("A service name is required.");
  if (name.length > 120) problems.push("The service name is too long.");
  if (name && others.some((other) => norm(other.name) === norm(name))) problems.push("Another service already has this name.");
  const kind = body.kind === undefined ? "slot" : body.kind;
  if (!Category.KINDS.includes(kind)) problems.push("The service kind is not valid.");

  const template = body.template === undefined || body.template === "" ? "standard" : body.template;
  if (!Category.TEMPLATES.includes(template)) problems.push("The menu editor type is not valid.");
  const themeIn = body.menuTheme && typeof body.menuTheme === "object" ? body.menuTheme : null;
  const menuTheme = themeIn
    ? Object.fromEntries(["primary", "gold", "background", "label", "motif"].map((key) => [key, text(themeIn[key]).slice(0, 60)]))
    : null;

  const slots = Array.isArray(body.timeSlots) ? body.timeSlots : [];
  const timeSlots = slots.map((slot) => ({
    label: text(slot?.label),
    startTime: text(slot?.startTime),
    endTime: text(slot?.endTime),
    capacity: Number.isFinite(Number(slot?.capacity)) && Number(slot.capacity) >= 0 ? Number(slot.capacity) : 0,
  }));
  if (timeSlots.some((slot) => !TIME_RE.test(slot.startTime) || !TIME_RE.test(slot.endTime))) problems.push("Every time slot needs a start and end time (HH:MM).");
  else {
    if (timeSlots.some((slot) => toMinutes(slot.endTime) <= toMinutes(slot.startTime))) problems.push("A time slot must end after it starts.");
    const sorted = [...timeSlots].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
    if (sorted.some((slot, index) => index > 0 && toMinutes(slot.startTime) < toMinutes(sorted[index - 1].endTime))) problems.push("Time slots must not overlap.");
  }
  timeSlots.forEach((slot) => { if (!slot.label) slot.label = `${slot.startTime} - ${slot.endTime}`; });

  const wholeOrNull = (value) => (value === undefined || value === null || value === "" ? null : Number(value));
  const minGuests = wholeOrNull(body.minGuests);
  const maxGuests = wholeOrNull(body.maxGuests);
  if (minGuests !== null && (!Number.isInteger(minGuests) || minGuests < 1)) problems.push("Minimum guests must be a whole number from 1.");
  if (maxGuests !== null && (!Number.isInteger(maxGuests) || maxGuests < 1)) problems.push("Maximum guests must be a whole number from 1.");
  if (minGuests !== null && maxGuests !== null && minGuests > maxGuests) problems.push("Minimum guests cannot be more than maximum guests.");
  const advancePercent = wholeOrNull(body.advancePercent);
  if (advancePercent !== null && (!Number.isFinite(advancePercent) || advancePercent < 0 || advancePercent > 100)) problems.push("Advance percent must be between 0 and 100.");

  const list = (value) => (Array.isArray(value) ? [...new Set(value.map(text).filter(Boolean))] : []);
  const aliases = { en: list(body.aliases?.en), roman: list(body.aliases?.roman), ur: list(body.aliases?.ur) };
  const keywords = { en: list(body.keywords?.en), roman: list(body.keywords?.roman), ur: list(body.keywords?.ur) };

  if (problems.length) throw new AppError("SERVICE_INVALID", { message: problems[0], details: { problems } });
  return {
    name, kind, template, keywords, menuTheme, menuLabel: text(body.menuLabel).slice(0, 80), shortName: text(body.shortName).slice(0, 40), timeSlots, minGuests, maxGuests, advancePercent, aliases,
    icon: text(body.icon).slice(0, 16),
    color: text(body.color).slice(0, 20),
    mediaEnabled: body.mediaEnabled === undefined ? true : Boolean(body.mediaEnabled),
    active: body.active === undefined ? true : Boolean(body.active),
    sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
  };
}

module.exports = {
  loadCategories, peekCategories, clearCategoryCache, matchCategory, resolveCategory, resolveCategorySync,
  assertValid, findServiceProblem, isKnownCategory, timeSlotsFor, validateCategoryInput,
  templateOf, templateOfNameSync, findByExactName, serviceForTemplate, serviceForTemplateSync, serviceOfKindSync,
  slotKeyOf, serviceForSlotKeySync,
};
