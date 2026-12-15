const Booking = require("../models/Booking");

// A customer sometimes confirms twice: a step after saving failed, the bot handed over, and the customer wrote "yes"
// again. Every WhatsApp message has its own id, so the request key did not stop a second booking, the proof and the
// verification went to the second one, and the first stayed pending for the bot to talk about.
// An open booking with the same customer, service, date, time and guests from the last day is that same booking.
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const OPEN_STATUSES = ["pending", "pending_payment_verification"];

const findSameOpenBooking = (payload, { model = Booking, now = Date.now() } = {}) => model.findOne({
  restaurantId: payload.restaurantId,
  customerPhone: payload.customerPhone,
  bookingCategory: payload.bookingCategory,
  bookingDate: payload.bookingDate,
  bookingTime: payload.bookingTime,
  numberOfPersons: payload.numberOfPersons,
  status: { $in: OPEN_STATUSES },
  createdAt: { $gte: new Date(now - DUPLICATE_WINDOW_MS) },
}).sort({ createdAt: -1 });

module.exports = { findSameOpenBooking, DUPLICATE_WINDOW_MS, OPEN_STATUSES };
