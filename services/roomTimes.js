const Menu = require("../models/Menu");
const categoryService = require("./categoryService");
const logger = require("../utils/logger");

// The hotel's own check-in and check-out times (step P3.6). They are written for customers on the Rooms menu
// ("2:00 PM"), while a booking stores a 24-hour time, so the text is read once and turned into HH:MM.
// Nothing here assumes a time: when the menu has none, the caller's fallback is used.
const CACHE_MS = 60 * 1000;
const cache = new Map();

const clearRoomTimeCache = (restaurantId) => { if (restaurantId) cache.delete(restaurantId); else cache.clear(); };

// "2:00 PM" / "2 pm" / "14:00" / "02:30pm" -> "14:00". Anything else -> null.
const toClock24 = (text) => {
  const value = String(text || "").trim().toLowerCase();
  const match = value.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const half = match[3];
  if (!Number.isInteger(hour) || hour < 0 || minute > 59) return null;
  if (half) {
    if (hour < 1 || hour > 12) return null;
    if (half === "pm" && hour !== 12) hour += 12;
    if (half === "am" && hour === 12) hour = 0;
  } else if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

// The service whose kind is "room"; its menu holds the times. Falls back to no menu rather than guessing a name.
const roomMenu = async (restaurantId) => {
  const categories = await categoryService.loadCategories(restaurantId);
  const service = (categories || []).find((item) => item.kind === "room");
  if (!service) return null;
  return Menu.findOne({ restaurantId, category: service.name }).select("roomCheckInTime roomCheckOutTime").lean();
};

// { checkIn, checkOut } as HH:MM, or null for a time the hotel has not set.
const roomClockTimes = async (restaurantId) => {
  const hit = cache.get(restaurantId);
  if (hit && Date.now() - hit.loadedAt < CACHE_MS) return hit.value;
  let value = { checkIn: null, checkOut: null };
  try {
    const menu = await roomMenu(restaurantId);
    value = { checkIn: toClock24(menu && menu.roomCheckInTime), checkOut: toClock24(menu && menu.roomCheckOutTime) };
  } catch (error) {
    logger.warn("Room check-in time could not be read:", error.message);
  }
  cache.set(restaurantId, { value, loadedAt: Date.now() });
  return value;
};

// The time a room booking is saved with: the hotel's check-in time, or the given fallback.
const roomCheckInBookingTime = async (restaurantId, fallback) => (await roomClockTimes(restaurantId)).checkIn || fallback;

module.exports = { toClock24, roomClockTimes, roomCheckInBookingTime, clearRoomTimeCache };
