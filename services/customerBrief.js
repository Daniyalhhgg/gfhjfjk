const Chat = require("../models/Chat");
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const Reminder = require("../models/Reminder");
const AgentRequest = require("../models/AgentRequest");
const CustomerProfile = require("../models/CustomerProfile");
const CustomerNote = require("../models/CustomerNote");
const CustomerLanguage = require("../models/CustomerLanguage");
const AppError = require("../errors/AppError");
const defaults = require("../config/customerBriefDefaults");
const { normalizePhone } = require("./languageService");

// One memory for the bot (step P4.7): who the customer is, what is open, what staff promised and the last conversation,
// including messages staff wrote in human mode. The brief only reports facts the CRM holds; it never guesses.
const CLOSED_STATUSES = ["cancelled", "completed", "no_show"];
// An event booking has a stage, not a status. These stages mean it is over or will not happen.
const CLOSED_STAGES = ["executed", "feedback", "no_booking"];
const PAID_STATUSES = ["advance_received", "paid"];

// Numbers are stored with and without "+" and spaces, so match on the last digits with any separators between them.
const phonePattern = (digits) => new RegExp(`${digits.slice(-defaults.phoneTailDigits).split("").join("\\D*")}\\D*$`);

// The prompt asks for the brief on every customer message, so each query reads only the fields the brief shows.
const SELECT = Object.freeze({
  chat: "sender customerMessage botReply messageType createdAt",
  booking: "status paymentStatus bookingCategory package bookingDate numberOfPersons totalAmount advanceAmount paymentDeadlineAt paymentScreenshotUrl paymentDeclineReason customerName",
  eventBooking: "stage bookingType paymentStatus paymentDeclineReason paymentDeadlineAt quotation answers acceptedAlternateDate",
  reminder: "reason reminderDate reminderTime",
  request: "status",
  note: "text at",
});

const clip = (value) => String(value || "").replace(/\s+/g, " ").trim().slice(0, defaults.messageChars);

const sourceModels = () => ({ Chat, Booking, WeddingBooking, Reminder, AgentRequest, CustomerProfile, CustomerNote, CustomerLanguage });

// Standard and event bookings keep their facts in different fields; one line reads both.
const bookingLine = (row, kind) => ({
  kind,
  id: String(row._id),
  service: row.bookingCategory || row.package || row.bookingType || "",
  status: row.status || row.stage || "",
  date: row.bookingDate || row.acceptedAlternateDate || (row.answers && (row.answers.weddingDate || row.answers.eventDate)) || null,
  guests: row.numberOfPersons || (row.quotation && row.quotation.guests) || (row.answers && row.answers.guests) || null,
  totalAmount: row.totalAmount ?? (row.quotation && row.quotation.total) ?? null,
  advanceAmount: row.advanceAmount ?? (row.quotation && row.quotation.advanceRequired) ?? null,
  paymentStatus: row.paymentStatus || "",
  paymentDeadlineAt: row.paymentDeadlineAt || null,
  paymentProofOnFile: Boolean(row.paymentScreenshotUrl),
});

// Warnings the bot must respect. Each one is a stored fact, such as a refused advance or a request for a person.
const cautionsOf = ({ standard, events, requests, profile }) => {
  const cautions = [];
  // Only an open booking can still be refused: a cancelled or finished one keeps its old reason, which is not a warning.
  const open = (row) => !CLOSED_STATUSES.includes(row.status) && !CLOSED_STAGES.includes(row.stage);
  for (const row of [...standard, ...events].filter(open)) {
    if (row.paymentDeclineReason) cautions.push({ code: "advance_refused", detail: clip(row.paymentDeclineReason), bookingId: String(row._id) });
    else if (["payment_declined", "rejected"].includes(row.paymentStatus)) cautions.push({ code: "advance_refused", detail: "", bookingId: String(row._id) });
  }
  if (requests.some((row) => ["open", "taken"].includes(row.status))) cautions.push({ code: "human_handling", detail: "" });
  if (profile && profile.doNotContact) cautions.push({ code: "do_not_contact", detail: "" });
  return cautions;
};

const buildBrief = async (restaurantId, rawPhone, models = sourceModels()) => {
  const phone = normalizePhone(rawPhone);
  if (phone.length < 7) throw new AppError("VALIDATION_FAILED", { message: "A valid phone is required." });
  const pattern = phonePattern(phone);
  const byPhone = { restaurantId, customerPhone: { $regex: pattern } };
  const [chats, standard, events, reminders, requests, profile, notes, language] = await Promise.all([
    models.Chat.find(byPhone).select(SELECT.chat).sort({ createdAt: -1 }).limit(defaults.recentMessages).lean(),
    models.Booking.find(byPhone).select(SELECT.booking).sort({ createdAt: -1 }).limit(defaults.historyBookings).lean(),
    models.WeddingBooking.find(byPhone).select(SELECT.eventBooking).sort({ createdAt: -1 }).limit(defaults.historyBookings).lean(),
    models.Reminder.find({ restaurantId, fromNumber: { $regex: pattern }, status: "pending" }).select(SELECT.reminder).sort({ createdAt: -1 }).limit(defaults.reminders).lean(),
    models.AgentRequest.find({ restaurantId, phoneKey: { $regex: pattern } }).select(SELECT.request).sort({ createdAt: -1 }).limit(defaults.requests).lean(),
    models.CustomerProfile.findOne({ restaurantId, phone }).lean(),
    models.CustomerNote.find({ restaurantId, phone, visibility: "bot" }).select(SELECT.note).sort({ at: -1 }).limit(defaults.notes).lean(),
    models.CustomerLanguage.findOne({ restaurantId, phone }).lean(),
  ]);

  const completedVisits = standard.filter((row) => ["completed", "checked_in"].includes(row.status)).length;
  const closed = (row) => CLOSED_STATUSES.includes(row.status) || CLOSED_STAGES.includes(row.stage);
  const open = (rows, kind) => rows.filter((row) => !closed(row)).map((row) => bookingLine(row, kind));
  const openBookings = [...open(standard, "standard"), ...open(events, "event")].slice(0, defaults.openBookings);

  return {
    phone,
    profile: {
      name: (profile && profile.displayName) || (standard[0] && standard[0].customerName) || "",
      language: (language && language.language) || null,
      visits: completedVisits,
      preferences: (profile && profile.preferences) || {},
      tags: (profile && profile.tags) || [],
    },
    openBookings,
    awaitingPayment: openBookings.filter((line) => !PAID_STATUSES.includes(line.paymentStatus) && line.paymentStatus !== "not_required"),
    pendingReminders: reminders.map((row) => ({ reason: row.reason, date: row.reminderDate, time: row.reminderTime })),
    staffNotes: notes.map((row) => ({ text: clip(row.text), at: row.at })),
    // Oldest first, so the bot reads the conversation in order. "staff" marks what a person wrote in human mode.
    recentConversation: chats.slice().reverse().flatMap((row) => {
      if (row.sender === "customer") return [{ from: "customer", text: clip(row.customerMessage || `[${row.messageType || "media"}]`), at: row.createdAt }];
      if (row.sender === "admin") return [{ from: "staff", text: clip(row.botReply), at: row.createdAt }];
      return [
        ...(row.customerMessage ? [{ from: "customer", text: clip(row.customerMessage), at: row.createdAt }] : []),
        ...(row.botReply ? [{ from: "bot", text: clip(row.botReply), at: row.createdAt }] : []),
      ];
    }),
    cautions: cautionsOf({ standard, events, requests, profile }),
  };
};

module.exports = { buildBrief, phonePattern };
