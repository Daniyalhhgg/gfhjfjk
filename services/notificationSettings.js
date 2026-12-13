// Notification and sound settings (step P8.9), on two levels:
// 1. the admin sets defaults per role (Setting.notificationSettings.roleDefaults) and the escalation time;
// 2. each staff member adjusts for themselves (Admin.notificationPrefs) within what the admin allows:
//    an event the admin switched off for the role stays off, and critical events are never muted.
// The browser receives the effective settings and decides sound and display; the server only emits events.
const Setting = require("../models/Setting");
const Admin = require("../models/Admin");
const AppError = require("../errors/AppError");
const { EVENTS, SOUNDS, eventOf } = require("../config/notificationEvents");

const ROLES = Object.freeze(["admin", "manager"]);
const DEFAULT_ESCALATION_MINUTES = 10;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const bool = (value, fallback) => (typeof value === "boolean" ? value : fallback);
const int = (value, min, max, fallback) => { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback; };

// Cleans one event's settings, starting from the given base so missing fields keep their value.
const cleanEvent = (input = {}, base) => ({
  enabled: bool(input.enabled, base.enabled),
  bell: bool(input.bell, base.bell),
  sound: bool(input.sound, base.sound),
  soundName: SOUNDS.includes(input.soundName) ? input.soundName : base.soundName,
  volume: int(input.volume, 0, 100, base.volume),
  repeatSeconds: int(input.repeatSeconds, 0, 600, base.repeatSeconds),
  desktop: bool(input.desktop, base.desktop),
  push: bool(input.push, base.push),
  whatsapp: bool(input.whatsapp, base.whatsapp),
  onlyMine: bool(input.onlyMine, Boolean(base.onlyMine)),
});

// Critical events always ring and are never switched off.
const lockCritical = (event, settings) => (event.critical ? { ...settings, enabled: true, bell: true, sound: true, volume: Math.max(settings.volume, 30) } : settings);

const roleDefaultsFrom = (stored = {}) => Object.fromEntries(ROLES.map((role) => [role, Object.fromEntries(EVENTS.map((event) =>
  [event.code, lockCritical(event, cleanEvent(stored?.[role]?.[event.code], event.defaults))]))]));

const cleanGlobal = (input = {}, base = {}) => ({
  masterVolume: int(input.masterVolume, 0, 100, base.masterVolume ?? 100),
  doNotDisturb: bool(input.doNotDisturb, Boolean(base.doNotDisturb)),
  quietHours: {
    enabled: bool(input.quietHours?.enabled, Boolean(base.quietHours?.enabled)),
    start: TIME.test(input.quietHours?.start || "") ? input.quietHours.start : (base.quietHours?.start || "22:00"),
    end: TIME.test(input.quietHours?.end || "") ? input.quietHours.end : (base.quietHours?.end || "08:00"),
  },
});

// What one person gets: the role default, then their own choices where the role default allows them.
const effectiveFor = (roleDefault, prefs = {}) => Object.fromEntries(EVENTS.map((event) => {
  const base = roleDefault[event.code];
  const own = prefs.events?.[event.code];
  let settings = own ? cleanEvent(own, base) : base;
  if (!base.enabled) settings = { ...settings, enabled: false };        // the admin switched it off for this role
  if (!base.whatsapp) settings = { ...settings, whatsapp: false };      // WhatsApp escalation is the admin's choice
  return [event.code, lockCritical(event, settings)];
}));

async function readSettings(admin) {
  const [setting, person] = await Promise.all([
    Setting.findOne({ restaurantId: admin.restaurantId }).select("notificationSettings").lean(),
    Admin.findById(admin._id).select("notificationPrefs").lean(),
  ]);
  const roleDefaults = roleDefaultsFrom(setting?.notificationSettings?.roleDefaults);
  const role = ROLES.includes(admin.role) ? admin.role : "manager";
  const prefs = person?.notificationPrefs || {};
  return {
    events: EVENTS.map(({ code, label, critical = false, defaults }) => ({ code, label, critical, defaults })),
    sounds: SOUNDS,
    roles: ROLES,
    escalationMinutes: int(setting?.notificationSettings?.escalationMinutes, 1, 240, DEFAULT_ESCALATION_MINUTES),
    roleDefaults: admin.role === "admin" ? roleDefaults : { [role]: roleDefaults[role] },
    mine: { events: prefs.events || {}, ...cleanGlobal(prefs) },
    effective: { events: effectiveFor(roleDefaults[role], prefs), ...cleanGlobal(prefs) },
  };
}

async function saveRoleDefaults(admin, body = {}) {
  const input = body.roleDefaults || {};
  for (const role of Object.keys(input)) if (!ROLES.includes(role)) throw new AppError("VALIDATION_FAILED", { message: `Unknown role: ${role}` });
  const setting = await Setting.findOne({ restaurantId: admin.restaurantId }).select("notificationSettings").lean();
  const current = roleDefaultsFrom(setting?.notificationSettings?.roleDefaults);
  const next = Object.fromEntries(ROLES.map((role) => [role, Object.fromEntries(EVENTS.map((event) =>
    [event.code, lockCritical(event, cleanEvent(input[role]?.[event.code], current[role][event.code]))]))]));
  const escalationMinutes = int(body.escalationMinutes, 1, 240, int(setting?.notificationSettings?.escalationMinutes, 1, 240, DEFAULT_ESCALATION_MINUTES));
  await Setting.updateOne({ restaurantId: admin.restaurantId }, { $set: { "notificationSettings.roleDefaults": next, "notificationSettings.escalationMinutes": escalationMinutes } }, { upsert: true });
  return readSettings(admin);
}

async function saveMine(admin, body = {}) {
  const events = {};
  for (const [code, value] of Object.entries(body.events || {})) {
    const event = eventOf(code);
    if (!event) throw new AppError("VALIDATION_FAILED", { message: `Unknown event: ${code}` });
    events[code] = lockCritical(event, cleanEvent(value, event.defaults));
  }
  const person = await Admin.findById(admin._id).select("notificationPrefs").lean();
  const prefs = { events: { ...(person?.notificationPrefs?.events || {}), ...events }, ...cleanGlobal(body, person?.notificationPrefs || {}) };
  await Admin.updateOne({ _id: admin._id }, { $set: { notificationPrefs: prefs } });
  return readSettings(admin);
}

const escalationMinutesFor = async (restaurantId) => {
  const setting = await Setting.findOne({ restaurantId }).select("notificationSettings").lean();
  return int(setting?.notificationSettings?.escalationMinutes, 1, 240, DEFAULT_ESCALATION_MINUTES);
};

module.exports = { readSettings, saveRoleDefaults, saveMine, effectiveFor, roleDefaultsFrom, cleanEvent, escalationMinutesFor, ROLES };
