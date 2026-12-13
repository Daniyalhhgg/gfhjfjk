// Price check for bookings the WhatsApp AI creates (step P2.2).
// The CRM works out what the booking should cost from the live menu and compares it with the total the AI sent.
//   PRICE_CHECK_MODE=shadow   (default) a difference is recorded in the Error Log and on the booking; the booking is still saved
//   PRICE_CHECK_MODE=enforce  a difference stops the booking so staff can look at it
//   PRICE_CHECK_TOLERANCE     the largest difference ignored, in the hotel currency (default 1)
const { recordError } = require('./errorEvents');
const { applyOffer } = require('./offers');

const getMode = () => (String(process.env.PRICE_CHECK_MODE || '').trim().toLowerCase() === 'enforce' ? 'enforce' : 'shadow');

const getTolerance = () => {
  const value = Number(process.env.PRICE_CHECK_TOLERANCE);
  return Number.isFinite(value) && value >= 0 ? value : 1;
};

const round2 = (value) => Math.round(Number(value) * 100) / 100;

// Guests who pay: everyone except the children the child policy lets in free.
const billableGuests = (numberOfPersons, childPolicySnapshot) => {
  const guests = Number(numberOfPersons);
  if (!Number.isFinite(guests) || guests < 1) return null;
  const free = childPolicySnapshot?.enabled ? Number(childPolicySnapshot.freeChildren || 0) : 0;
  return Math.max(0, guests - free);
};

// Returns { status, expected, received, difference, billableGuests }.
// status is "match", "mismatch" or "not_checked" (no per-person menu price to compute from).
// An offer that can be used for this booking (already checked by offers.unusableReason) lowers the expected price.
const checkBookingPrice = ({ menu, numberOfPersons, childPolicySnapshot, receivedTotal, offer = null }) => {
  const received = round2(receivedTotal);
  const unitPrice = Number(menu?.price);
  const guests = billableGuests(numberOfPersons, childPolicySnapshot);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || guests === null) {
    return { status: 'not_checked', expected: null, received, difference: null, billableGuests: guests };
  }
  const offerResult = offer ? applyOffer(offer, { unitPrice, guests }) : null;
  const expected = offerResult && offerResult.applied ? offerResult.total : round2(unitPrice * guests);
  const difference = round2(received - expected);
  return {
    status: Math.abs(difference) > getTolerance() ? 'mismatch' : 'match',
    expected,
    received,
    difference,
    billableGuests: guests,
    ...(offerResult && offerResult.applied ? { offerDiscount: offerResult.discount, breakdown: offerResult.breakdown } : {}),
  };
};

// Records a mismatch for staff and tells the caller whether to stop the booking.
const handlePriceCheck = (result, { restaurantId, customerPhone, category }) => {
  if (result.status !== 'mismatch') return { block: false };
  recordError({
    code: 'PRICE_MISMATCH',
    restaurantId,
    customerPhone,
    detail: `${category || 'Booking'}: the AI total is ${result.received} but the menu price for ${result.billableGuests} paying guests is ${result.expected} (difference ${result.difference}).`,
    context: result,
  });
  return { block: getMode() === 'enforce' };
};

module.exports = { checkBookingPrice, handlePriceCheck, billableGuests, getMode, getTolerance };
