const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeHotel, todayKey, formatMoney, formatDate, isValidTimezone, getHotelSync } = require('../services/hotelConfig');

test('empty settings fall back to the built-in defaults and saved values win', () => {
  const defaults = mergeHotel(null);
  assert.ok(defaults.timezone && defaults.currency && defaults.locale && defaults.defaultLanguage);
  const saved = mergeHotel({ timezone: 'Europe/London', currency: 'GBP', currencySymbol: '£', name: ' Grand ' });
  assert.equal(saved.timezone, 'Europe/London');
  assert.equal(saved.currency, 'GBP');
  assert.equal(saved.name, 'Grand');
  assert.equal(saved.locale, defaults.locale);
});

test('changing the timezone moves "today" for the same moment', () => {
  const moment = new Date('2026-03-10T23:30:00Z');
  assert.equal(todayKey(moment, 'UTC'), '2026-03-10');
  assert.equal(todayKey(moment, 'Pacific/Auckland'), '2026-03-11');
  assert.equal(todayKey(moment, 'America/Los_Angeles'), '2026-03-10');
});

test('timezone validation accepts real zones and rejects nonsense', () => {
  assert.equal(isValidTimezone('Asia/Karachi'), true);
  assert.equal(isValidTimezone('Mars/Olympus'), false);
  assert.equal(isValidTimezone(''), false);
});

test('money and dates use the hotel currency, locale and timezone', () => {
  const hotel = { locale: 'en-GB', currencySymbol: '£', timezone: 'Europe/London' };
  assert.equal(formatMoney(1234.5, hotel), '£ 1,234.5');
  assert.equal(formatMoney('abc', hotel), '');
  assert.equal(formatDate('2026-07-01T23:30:00Z', { dateStyle: 'short', timeStyle: 'short' }, hotel).includes('02/07/2026'), true);
});

test('the synchronous reader returns usable values without a database connection', () => {
  const hotel = getHotelSync('no-such-hotel');
  assert.ok(hotel.timezone);
});
