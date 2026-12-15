// Changes to a saved booking (guests, date, time and so on): the new price after staff edit the booking, the list of
// what changed for the customer's update message, and the customer's open booking for a change request from WhatsApp.
const Booking = require("../models/Booking");
const { checkBookingPrice } = require("./pricing");
const { renderMessage } = require("./messageTemplates");
const briefDefaults = require("../config/customerBriefDefaults");
const STATUS_LABELS = require("../seeds/data/customer-booking-status.json");

const round2 = (value) => Math.round(Number(value) * 100) / 100;
// Bookings a customer can still ask to change.
const OPEN_STATUSES = Object.freeze(["pending", "pending_payment_verification", "confirmed"]);

// The fields the customer is told about when staff change them, in the order they are listed.
const CHANGE_FIELDS = Object.freeze([
  { field: "package", label: "Package" },
  { field: "bookingCategory", label: "Service" },
  { field: "bookingDate", label: "Date", kind: "date" },
  { field: "bookingTime", label: "Time" },
  { field: "numberOfPersons", label: "Guests" },
  { field: "roomType", label: "Room type" },
  { field: "numberOfRooms", label: "Rooms" },
  { field: "checkOutDate", label: "Check-out", kind: "date" },
  { field: "specialRequests", label: "Special requests" },
  { field: "totalAmount", label: "Total bill", kind: "money" },
  { field: "advanceAmount", label: "Advance", kind: "money" },
]);

const comparable = (value, kind) => {
  if (value === undefined || value === null || value === "") return "";
  if (kind === "date") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
  }
  if (kind === "money") return String(round2(value));
  return String(value).trim();
};

// One line per changed field, such as "Guests: 10 → 8". format turns a value into the text the customer reads.
const changeLines = (before, after, format = {}) => CHANGE_FIELDS.flatMap(({ field, label, kind }) => {
  const from = comparable(before && before[field], kind);
  const to = comparable(after && after[field], kind);
  if (from === to) return [];
  const show = (value, raw) => (value === "" ? "-" : format[kind] ? format[kind](raw) : value);
  return [`${label}: ${show(from, before[field])} → ${show(to, after[field])}`];
});

// The new total when staff change the guest count. The price that changes is the price of the guests added or taken
// away, worked out like a new booking (menu price, the booking's offer, children who are free), so anything already
// agreed in the old total stays. Returns null when the menu has no per-person price to work from.
const recalculatedTotal = ({ booking, newPersons, menu }) => {
  const oldPersons = Number(booking.numberOfPersons);
  const persons = Number(newPersons);
  if (!Number.isInteger(persons) || persons < 1 || persons === oldPersons) return null;
  const offer = booking.offerSnapshot || null;
  const priceFor = (count) => checkBookingPrice({ menu, numberOfPersons: count, childPolicySnapshot: booking.childPolicySnapshot, receivedTotal: 0, offer });
  const before = priceFor(oldPersons);
  const after = priceFor(persons);
  if (before.status === "not_checked" || after.status === "not_checked") return null;
  return Math.max(0, round2(Number(booking.totalAmount || 0) + after.expected - before.expected));
};

// The status the customer reads, in their language.
const statusLabel = (status, language) => {
  const labels = STATUS_LABELS[status];
  if (!labels) return String(status || "");
  return labels[language] || labels.en || String(status);
};

// The update message for the customer: a template for the sentences, the booking's own values for the lines.
const customerUpdateMessage = async ({ booking, changes, detailLines, render = renderMessage }) => {
  const language = booking.customerLanguage || "en";
  const rendered = await render("booking_updated_customer", language, {
    NAME: booking.customerName || "",
    CHANGES: changes.join("\n"),
    DETAILS: detailLines.join("\n"),
    STATUS: statusLabel(booking.status, language),
  }, { restaurantId: booking.restaurantId });
  return rendered.text;
};

// Numbers are stored with and without "+" and spaces, so match on the last digits with any separators between them.
const phoneTail = (digits) => new RegExp(`${String(digits).slice(-briefDefaults.phoneTailDigits).split("").join("\\D*")}\\D*$`);

// The customer's newest booking that can still be changed.
const findOpenBookingForPhone = async (restaurantId, phone, { model = Booking } = {}) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  return model.findOne({ restaurantId, customerPhone: { $regex: phoneTail(digits) }, status: { $in: OPEN_STATUSES } })
    .sort({ createdAt: -1 });
};

module.exports = { CHANGE_FIELDS, changeLines, recalculatedTotal, statusLabel, customerUpdateMessage, findOpenBookingForPhone, OPEN_STATUSES };
