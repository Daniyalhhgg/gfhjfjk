const defaults = require('../config/offerDefaults');
const { getTimezone } = require('./hotelConfig');

// Offers as rules the server can apply (step P3.8).
// Dates are compared as calendar days in the hotel time zone, and the last day counts to its end,
// so an offer ending on 23 Oct stops at midnight hotel time, not at midnight UTC.

const round2 = (value) => Math.round(Number(value) * 100) / 100;

const dayKey = (value, timeZone) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};

const weekdayOf = (date, timeZone) => {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
};

// draft: switched off by staff before it ever ran. disabled: switched off by staff. scheduled / active / ended come from the dates.
const statusOf = (offer, now = new Date(), timeZone = getTimezone()) => {
  if (!offer) return 'ended';
  if (offer.isActive === false) return offer.endedAt ? 'ended' : 'disabled';
  const today = dayKey(now, timeZone);
  const start = dayKey(offer.validFrom, timeZone);
  const end = dayKey(offer.validTo, timeZone);
  if (offer.endedAt) return 'ended';
  if (end && today > end) return 'ended';
  if (start && today < start) return 'scheduled';
  return 'active';
};

const isActive = (offer, now, timeZone) => statusOf(offer, now, timeZone) === 'active';

// Offers the customer may see and book today: only active ones.
const activeOffers = (menu, now, timeZone) => (menu && menu.offers ? menu.offers : []).filter((offer) => isActive(offer, now, timeZone));

// Why an offer cannot be used for this booking, or null when it can. The reason is a code the screen and the bot translate.
const unusableReason = (offer, { guests, now = new Date(), timeZone = getTimezone(), customerRedemptions = 0 } = {}) => {
  if (!isActive(offer, now, timeZone)) return 'OFFER_NOT_ACTIVE';
  if (Number(offer.minGuests) > 0 && Number(guests) < Number(offer.minGuests)) return 'OFFER_MIN_GUESTS';
  if (Array.isArray(offer.days) && offer.days.length && !offer.days.includes(weekdayOf(now, timeZone))) return 'OFFER_WRONG_DAY';
  if (Number(offer.maxRedemptions) > 0 && Number(offer.redemptions || 0) >= Number(offer.maxRedemptions)) return 'OFFER_LIMIT_REACHED';
  if (Number(offer.perCustomerLimit) > 0 && Number(customerRedemptions) >= Number(offer.perCustomerLimit)) return 'OFFER_CUSTOMER_LIMIT';
  return null;
};

// The price with the offer applied. unitPrice is per paying guest; guests is the paying guest count.
// Returns { applied, subtotal, discount, total, breakdown } and never lets the total go below zero.
const applyOffer = (offer, { unitPrice, guests }) => {
  const price = Number(unitPrice);
  const count = Number(guests);
  const subtotal = round2(price * count);
  const none = { applied: false, subtotal, discount: 0, total: subtotal, breakdown: `${count} × ${price} = ${subtotal}` };
  if (!offer || !defaults.priceTypes.includes(offer.type) || !(price > 0) || !(count > 0)) return none;
  const value = Number(offer.value);
  if (!(value > 0)) return none;
  const perPerson = offer.appliesTo !== 'per_booking';
  let total;
  let label;
  if (offer.type === 'percent') {
    const percent = Math.min(value, defaults.maxPercent);
    total = subtotal * (1 - percent / 100);
    label = `${offer.title || 'offer'} −${percent}%`;
  } else if (offer.type === 'fixed_off') {
    total = subtotal - (perPerson ? value * count : value);
    label = `${offer.title || 'offer'} −${perPerson ? `${value} per person` : value}`;
  } else {
    total = perPerson ? value * count : value;
    label = `${offer.title || 'offer'} price ${value}${perPerson ? ' per person' : ''}`;
  }
  total = round2(Math.max(0, total));
  return { applied: true, subtotal, discount: round2(subtotal - total), total, breakdown: `${count} × ${price}, ${label} = ${total}` };
};

// Spelling, spacing and capital letters should not decide a price, so titles are compared without them.
const compare = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Finds the offer a booking asks for: by id, then by code, then by title among the active offers.
// The text may name the offer with different spacing or capitals; it is never guessed from a partly matching word.
const findOffer = (menu, { offerId, offerCode, offerApplied } = {}, now, timeZone) => {
  const all = menu && menu.offers ? menu.offers : [];
  if (offerId) {
    const byId = all.find((offer) => String(offer._id) === String(offerId));
    if (byId) return byId;
  }
  const live = activeOffers(menu, now, timeZone);
  const code = compare(offerCode);
  if (code) {
    const byCode = live.find((offer) => compare(offer.code) === code);
    if (byCode) return byCode;
  }
  const asked = compare(offerApplied);
  if (!asked) return null;
  const byCodeInText = live.find((offer) => offer.code && compare(offer.code) === asked);
  if (byCodeInText) return byCodeInText;
  return live.find((offer) => compare(offer.title) === asked) || null;
};

// What a booking keeps about the offer, so a later edit of the offer does not change an old booking.
const snapshotOf = (offer, result) => (offer ? {
  offerId: String(offer._id),
  title: offer.title || '',
  type: offer.type,
  value: offer.value,
  appliesTo: offer.appliesTo,
  discount: result ? result.discount : 0,
} : null);

// The fields staff may set. Unknown keys are ignored; wrong values are refused with a message.
const cleanOfferInput = (input = {}) => {
  const out = {};
  if (input.type !== undefined) {
    if (!defaults.types.includes(input.type)) return { error: 'Offer type is not valid' };
    out.type = input.type;
  }
  if (input.appliesTo !== undefined) {
    if (!defaults.appliesTo.includes(input.appliesTo)) return { error: 'Offer appliesTo is not valid' };
    out.appliesTo = input.appliesTo;
  }
  for (const key of ['value', 'minGuests', 'maxRedemptions', 'perCustomerLimit']) {
    if (input[key] === undefined || input[key] === null || input[key] === '') continue;
    const number = Number(input[key]);
    if (!Number.isFinite(number) || number < 0) return { error: `Offer ${key} must be zero or more` };
    out[key] = number;
  }
  if (out.type === 'percent' && out.value > defaults.maxPercent) return { error: `A percent offer cannot be more than ${defaults.maxPercent}` };
  if (input.code !== undefined) {
    const code = String(input.code).trim().slice(0, 40);
    if (/[^A-Za-z0-9 _-]/.test(code)) return { error: 'An offer code can hold letters, numbers, spaces, - and _ only' };
    out.code = code;
  }
  if (input.days !== undefined) {
    if (!Array.isArray(input.days) || input.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return { error: 'Offer days must be numbers from 0 (Sunday) to 6' };
    out.days = [...new Set(input.days)];
  }
  return { value: out };
};

// Offers that end within the next hours, for the staff notice.
const endingSoon = (offers, now = new Date(), timeZone = getTimezone(), hours = defaults.endingSoonHours) => offers.filter((offer) => {
  if (!isActive(offer, now, timeZone) || !offer.validTo) return false;
  const end = dayKey(offer.validTo, timeZone);
  const limit = dayKey(new Date(now.getTime() + hours * 3600000), timeZone);
  return end <= limit;
});

module.exports = { statusOf, isActive, activeOffers, unusableReason, applyOffer, findOffer, snapshotOf, cleanOfferInput, endingSoon, dayKey };
