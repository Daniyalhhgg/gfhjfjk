const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const { DEFAULT_RESTAURANT_ID } = require('../config/tenant');
const { getHotelDefaults } = require('../config/hotelDefaults');

// Hotel identity values (timezone, currency, language, name) come from Settings with built-in fallbacks.
// Values are cached for CACHE_MS and the cache is cleared whenever the hotel saves its settings, so a
// timezone change reaches the dashboard, slots, reminders and payment deadlines together.

const CACHE_MS = 60 * 1000;
const FIELDS = ['name', 'logoUrl', 'timezone', 'currency', 'currencySymbol', 'locale', 'defaultLanguage', 'brandColor'];

const cache = new Map(); // restaurantId -> { value, loadedAt, loading }

const merge = (stored) => {
  const base = getHotelDefaults();
  const result = { ...base };
  for (const key of FIELDS) {
    const value = stored && typeof stored[key] === 'string' ? stored[key].trim() : '';
    if (value) result[key] = value;
  }
  return result;
};

const isValidTimezone = (value) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return typeof value === 'string' && value.trim() !== '';
  } catch {
    return false;
  }
};

const refresh = async (restaurantId) => {
  const entry = cache.get(restaurantId) || { value: merge(null), loadedAt: 0, loading: null };
  const setting = await Setting.findOne({ restaurantId }).select('hotel').lean();
  entry.value = merge(setting && setting.hotel);
  entry.loadedAt = Date.now();
  entry.loading = null;
  cache.set(restaurantId, entry);
  return entry.value;
};

// Full hotel values, with a 60 second cache.
const getHotel = async (restaurantId = DEFAULT_RESTAURANT_ID) => {
  const entry = cache.get(restaurantId);
  if (entry && Date.now() - entry.loadedAt < CACHE_MS) return entry.value;
  return refresh(restaurantId);
};

// Synchronous read for code that cannot wait. Uses the last loaded values (or the fallbacks) and refreshes in the background.
const getHotelSync = (restaurantId = DEFAULT_RESTAURANT_ID) => {
  let entry = cache.get(restaurantId);
  if (!entry) {
    entry = { value: merge(null), loadedAt: 0, loading: null };
    cache.set(restaurantId, entry);
  }
  // Only read when the database is connected, so code that runs without it (tests, scripts) never waits on a query.
  if (mongoose.connection.readyState === 1 && Date.now() - entry.loadedAt >= CACHE_MS && !entry.loading) {
    entry.loading = refresh(restaurantId).catch(() => { entry.loading = null; });
  }
  return entry.value;
};

const getTimezone = (restaurantId) => getHotelSync(restaurantId).timezone;

const clearHotelCache = (restaurantId) => {
  if (restaurantId) cache.delete(restaurantId);
  else cache.clear();
};

// Loads the values once at startup so the first request already uses the saved timezone.
const primeHotelConfig = async (restaurantId = DEFAULT_RESTAURANT_ID) => {
  try {
    await refresh(restaurantId);
  } catch (error) {
    // A failed read keeps the fallbacks; the cache retries on the next call.
  }
};

// YYYY-MM-DD for the given moment in the hotel timezone.
const todayKey = (date = new Date(), timeZone = getTimezone()) => new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(date);

const formatMoney = (amount, hotel = getHotelSync()) => {
  const number = Number(amount);
  if (!Number.isFinite(number)) return '';
  const text = new Intl.NumberFormat(hotel.locale, { maximumFractionDigits: 2 }).format(number);
  return `${hotel.currencySymbol} ${text}`;
};

const formatDate = (value, options = { dateStyle: 'medium' }, hotel = getHotelSync()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(hotel.locale, { timeZone: hotel.timezone, ...options }).format(date);
};

module.exports = {
  CACHE_MS,
  FIELDS,
  getHotel,
  getHotelSync,
  getTimezone,
  clearHotelCache,
  primeHotelConfig,
  todayKey,
  formatMoney,
  formatDate,
  isValidTimezone,
  mergeHotel: merge,
};
