// The one list of dashboard numbers (step P6.1). Each metric has a code, a plain definition and the way it is built,
// so a number shown anywhere in the CRM can be explained and checked against this file.

const CONVERTED_STATUSES = Object.freeze(["confirmed", "checked_in", "completed"]);
const STATUSES = Object.freeze(["pending", "pending_payment_verification", "confirmed", "checked_in", "completed", "cancelled", "no_show"]);
const SOURCES = Object.freeze(["bot", "staff", "phone"]);
const DEFAULT_MIN_COMPARISON_BASE = 5;

// Stored booking source -> the three groups staff filter by.
const SOURCE_GROUPS = Object.freeze({
  "whatsapp-bot": "bot", whatsapp: "bot", phone: "phone", website: "staff", "in-person": "staff", crm: "staff",
});

// Wedding and corporate bookings keep a stage instead of a status. This is the one rule that turns a stage into the
// status staff see on the Bookings page; the pipeline in services/dashboardMetrics.js is built from it.
const EVENT_STAGE_STATUS = Object.freeze({
  confirmed: "confirmed",
  executed: "completed",
  feedback: "completed",
  no_booking: "cancelled",
  cancelled: "cancelled",
});
const EVENT_DEFAULT_STATUS = "pending";
const EVENT_PROOF_STAGE = "cs_verification";

const eventStatus = (stage, paymentStatus) => {
  if (EVENT_STAGE_STATUS[stage]) return EVENT_STAGE_STATUS[stage];
  if (stage === EVENT_PROOF_STAGE && paymentStatus === "proof_received") return "pending_payment_verification";
  return EVENT_DEFAULT_STATUS;
};

const DATE_BASIS = Object.freeze({
  created: "The day the booking was made (booked on).",
  event: "The day of the stay or event (event on).",
});

// kind: count = whole number, money = amount in the hotel currency, rate = percent, average = decimal.
const METRICS = Object.freeze({
  "bookings.total": { kind: "count", label: "Bookings", definition: "All standard, wedding and corporate bookings in the period, in any status, after the filters." },
  "bookings.pending": { kind: "count", label: "Pending", definition: "Bookings waiting for staff action or for the advance payment." },
  "bookings.pending_payment_verification": { kind: "count", label: "Payment verification", definition: "Bookings where the customer sent payment proof and staff still have to verify it." },
  "bookings.confirmed": { kind: "count", label: "Confirmed", definition: "Bookings staff confirmed and that have not yet happened." },
  "bookings.checked_in": { kind: "count", label: "Checked in", definition: "Guests who have arrived." },
  "bookings.completed": { kind: "count", label: "Completed", definition: "Stays and events that took place." },
  "bookings.cancelled": { kind: "count", label: "Cancelled", definition: "Bookings cancelled by staff, the customer or the payment deadline." },
  "bookings.no_show": { kind: "count", label: "No-show", definition: "Confirmed guests who did not arrive." },
  "revenue.confirmed": { kind: "money", label: "Revenue", definition: "Total amount of confirmed, checked-in and completed bookings. Cancelled and pending bookings are not counted." },
  "revenue.average": { kind: "money", label: "Average booking value", definition: "Revenue divided by the number of confirmed, checked-in and completed bookings." },
  conversion_rate: { kind: "rate", label: "Conversion", definition: "Confirmed, checked-in and completed bookings as a percentage of all bookings in the period." },
  cancel_rate: { kind: "rate", label: "Cancel rate", definition: "Cancelled bookings as a percentage of all bookings in the period.", invert: true },
  "guests.average": { kind: "average", label: "Average party size", definition: "Guests per booking, over bookings that have a guest count." },
  "customers.unique": { kind: "count", label: "Unique customers", definition: "Different phone numbers among the bookings in the period." },
  "chats.inbound": { kind: "count", label: "Customer messages", definition: "WhatsApp messages received from customers in the period. Service, status and source filters do not apply to messages." },
});

module.exports = {
  CONVERTED_STATUSES, STATUSES, SOURCES, SOURCE_GROUPS, DEFAULT_MIN_COMPARISON_BASE,
  EVENT_STAGE_STATUS, EVENT_DEFAULT_STATUS, EVENT_PROOF_STAGE, eventStatus, DATE_BASIS, METRICS,
};
