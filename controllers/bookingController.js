const mongoose = require("mongoose");
const logger = require("../utils/logger");
const { sendCaughtError } = require("../middleware/safeErrors");
const waClient = require("../services/whatsappClient");
const { getTimezone, getHotel, todayKey } = require("../services/hotelConfig");
const { statusToRestore, legacyPaymentRestore, holdsSlot } = require("../services/bookingRestore");
const { changeLines, recalculatedTotal, customerUpdateMessage } = require("../services/bookingChange");
const { roomCheckInBookingTime } = require("../services/roomTimes");
const roomDefaults = require("../config/roomDefaults");
const axios = require("axios");
const cloudinary = require("cloudinary").v2;
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const Chat = require("../models/Chat");
const Reminder = require("../models/Reminder");
const Setting = require("../models/Setting");
const Menu = require("../models/Menu");
const menuCategoryForPackage = require("../utils/menuCategory");
const { checkAvailability, timeToMinutes } = require("../services/availabilityService");
const { getRoomAvailability, dateObject: roomDateObject } = require("../services/roomAvailabilityService");
const { scheduleJob, cancelJob } = require("../services/reminderQueue");
const { validateReason } = require("../services/cancellationReasons");
const { parseReminderDateTime } = require("../utils/dateParser");
const { publishDashboardNotification } = require("../services/dashboardNotificationService");
const { getSupportSettings, isSupportTypeAvailable } = require("../services/supportSettings");
const { buildCustomerCancellationMessage } = require("../services/bookingCancellation");
const { sendWhatsAppText: sendWhatsAppTextService } = require("../services/whatsappText");
const { buildChildPolicySnapshot } = require("../services/childPolicy");
const {
  getBookingPaymentPolicy,
  getBookingPaymentPolicyForCategory,
  fallbackAdvancePercent,
  calculateAdvanceAmount,
  setPaymentDeadline,
} = require("../services/bookingPaymentPolicy");
const { checkBookingPrice, handlePriceCheck } = require("../services/pricing");
const offerRules = require("../services/offers");
const { findServiceProblem, resolveCategory, timeSlotsFor, findByExactName, peekCategories, slotKeyOf, serviceForSlotKeySync, serviceOfKindSync, serviceForTemplateSync, templateOfNameSync } = require("../services/categoryService");
const { paymentInstructionsFor, buildInstructions: buildPaymentInstructions, accountSnapshot } = require("../services/paymentAccountService");
const { isRecentPaymentProofRequest, mediaUnreadableReply } = require("../services/whatsappMediaIntent");
const { renderMessage } = require("../services/messageTemplates");
const { loadKeywordLists, wordsOf, matchedWords } = require("../services/keywordService");
const paymentProof = require("../services/paymentProofService");
const { findSameOpenBooking } = require("../services/bookingDuplicates");
const { detectLanguageNow } = require("../services/languageService");

const cleanEnvValue = (value) => String(value ?? "")
  .replace(/^\uFEFF/, "")
  .trim()
  .replace(/^['"]+|['"]+$/g, "")
  .trim();

const readEnv = (name) => {
  if (Object.prototype.hasOwnProperty.call(process.env, name)) {
    return cleanEnvValue(process.env[name]);
  }
  const match = Object.keys(process.env).find((key) => key.trim() === name);
  return match ? cleanEnvValue(process.env[match]) : "";
};

// Payment details come from the Payment Accounts page (services/paymentAccountService.js).
const paymentInstructions = (booking, options = {}) => paymentInstructionsFor(
  booking?.restaurantId || options.restaurantId,
  booking,
  { service: booking?.bookingCategory || options.service, advancePercent: options.advancePercent },
);

const unconfiguredPayment = (booking) => buildPaymentInstructions({ account: null, booking, advancePercent: booking?.advancePercent });

const notifyDashboard = (req, booking, event, title, message) => publishDashboardNotification(req, {
  restaurantId: booking.restaurantId,
  sourceKey: `${event}:${booking._id}:${booking.updatedAt?.getTime() || Date.now()}`,
  type: event,
  title,
  message,
  entityType: "booking",
  entityId: String(booking._id),
}).catch((error) => logger.error(`Dashboard ${event} notification failed:`, error));

const emitBooking = (req, event, booking) => {
  const io = req.app.get("io");
  if (event === "new_booking") {
    const packageName = booking.package || booking.selectedMenuName || "Booking";
    void notifyDashboard(req, booking, "new_booking", "New booking received", `${booking.customerName || "Customer"} · ${packageName}`);
  }
  if (!io) return;
  if (event === "new_booking") {
    io.to("chat-admins").emit(event, {
      type: "NEW_BOOKING",
      data: booking,
      bookingId: booking._id,
      restaurantId: booking.restaurantId,
      booking,
    });
    return;
  }
  io.to("chat-admins").emit(event, { bookingId: booking._id, restaurantId: booking.restaurantId, booking });
};
const timeString = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const formatPkDate = (value) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-PK", {
    timeZone: getTimezone(),
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};
const moneyPk = (value) => `Rs ${Number(value || 0).toLocaleString("en-PK")}`;
const { digitsOnly, matchPhone } = require("../utils/phone");
const detectLanguage = (text, fallback = "en") => detectLanguageNow(text, fallback);
const bookingDetailLines = (booking) => [
  `Package: ${booking.package || "Not recorded"}`,
  booking.bookingCategory ? `Category: ${booking.bookingCategory}` : "",
  ...(booking.selectedItems || []).map((item) => `Item: ${item.name}${item.quantity > 1 ? ` x${item.quantity}` : ""}`),
  ...(booking.bookingDetails || []).map((detail) => `${detail.label}: ${detail.value}`),
  booking.roomType ? `Room type: ${booking.roomType}` : "",
  booking.roomType ? `Rooms: ${booking.numberOfRooms || 1}` : "",
  booking.roomType ? `Check-in: ${formatPkDate(booking.bookingDate)}` : `Date: ${formatPkDate(booking.bookingDate)}`,
  booking.checkOutDate ? `Check-out: ${formatPkDate(booking.checkOutDate)}` : "",
  booking.roomType ? "" : `Time: ${booking.bookingTime || "Not recorded"}`,
  `Guests: ${booking.numberOfPersons || "Not recorded"}`,
  ...(booking.childPolicySnapshot?.enabled ? [
    `Children under ${booking.childPolicySnapshot.ageLimit}: ${booking.childPolicySnapshot.childrenUnderAge}`,
    `Free children: ${booking.childPolicySnapshot.freeChildren}`,
    booking.childPolicySnapshot.requiresGuardian && booking.childPolicySnapshot.childrenUnderAge > 0
      ? `Parent/guardian accompanying: ${booking.childPolicySnapshot.guardianAccompanied ? "Yes" : "No"}`
      : "",
  ] : []),
  booking.specialRequests ? `Special requests: ${booking.specialRequests}` : "",
].filter(Boolean);
// The confirmation message: its sentences are message templates, its numbers come from the booking (step P4.2).
const bookingConfirmationText = async (booking) => {
  const language = booking.customerLanguage || "en";
  const restaurantId = booking.restaurantId;
  const noAdvance = Number(booking.advancePercent ?? fallbackAdvancePercent()) === 0;
  const hotel = await getHotel(restaurantId);
  const line = async (key, vars = {}) => (await renderMessage(key, language, vars, { restaurantId })).text;
  return [
    await line(noAdvance ? "booking_confirmed_intro_no_advance" : "booking_confirmed_intro_paid", { NAME: booking.customerName }),
    "",
    ...bookingDetailLines(booking),
    `Total bill: ${moneyPk(booking.totalAmount)}`,
    noAdvance ? `Advance required: ${moneyPk(0)}` : `Advance received: ${moneyPk(booking.advanceAmount)}`,
    "",
    await line("booking_confirmed_thanks", { HOTEL_NAME: hotel.name }),
  ].join("\n");
};
const customerWaitText = async (language, restaurantId) => (await renderMessage("payment_verify_wait", language, {}, { restaurantId })).text;
const customerCsNotifyFailureText = async (language, restaurantId) => (await renderMessage("staff_alert_failed_customer", language, {}, { restaurantId })).text;
const proofReceivedText = async (language, restaurantId) => (await renderMessage("payment_proof_verifying", language, {}, { restaurantId })).text;
const proofSavedForSupportHoursText = async (language, restaurantId) => (await renderMessage("payment_proof_saved_support_hours", language, {}, { restaurantId })).text;
const updateSavedForSupportHoursText = async (language, restaurantId) => (await renderMessage("update_saved_support_hours", language, {}, { restaurantId })).text;
const proofConfirmQuestion = async (language, restaurantId) => (await renderMessage("payment_proof_confirm_yes_no", language, {}, { restaurantId })).text;
async function sendWhatsAppText(to, body) {
  await waClient.sendText(to, body);
}
async function notifyCsTeam({
  caption,
  mediaUrl,
  mediaType = "image",
  mediaFilename = "",
  restaurantId = DEFAULT_RESTAURANT_ID,
  scheduleType = "human_request",
  alertType = scheduleType,
}) {
  try {
    const settings = await getSupportSettings(restaurantId);
    const recipientType = ["payment_alert", "human_request", "booking_issue"].includes(alertType)
      ? alertType
      : "human_request";
    const effectiveScheduleType = alertType === "booking_issue" ? "booking_alert" : scheduleType;
    if (!isSupportTypeAvailable(settings, effectiveScheduleType)) return null;
    const csNumber = cleanEnvValue(settings.whatsappAlertNumbers?.[recipientType] || process.env.WHATSAPP_CS_TEAM_NUMBER);
    const phoneNumberId = cleanEnvValue(process.env.WHATSAPP_PHONE_NUMBER_ID);
    const accessToken = cleanEnvValue(process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN);
    if (!csNumber) return `Configure the ${recipientType} WhatsApp recipient in CRM Support > WhatsApp Alert Numbers.`;
    if (!phoneNumberId || !accessToken) {
      logger.error("WhatsApp CS notify skipped: WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN is missing after trim.");
      return "WhatsApp Cloud API credentials are not configured.";
    }
    const payload = mediaUrl
      ? {
        messaging_product: "whatsapp",
        to: digitsOnly(csNumber),
        type: mediaType,
        [mediaType]: {
          link: mediaUrl,
          ...(mediaType === "document" && mediaFilename ? { filename: mediaFilename } : {}),
          ...(["image", "video", "document"].includes(mediaType) ? { caption } : {}),
        },
      }
      : {
        messaging_product: "whatsapp",
        to: digitsOnly(csNumber),
        type: "text",
        text: { body: caption },
      };
    const options = { phoneNumberId, accessToken };
    let response;
    try {
      response = await waClient.sendMessage(payload, options);
    } catch (error) {
      if (!mediaUrl || error.response?.status !== 400) throw error;
      logger.warn("WhatsApp CS media alert was rejected; trying text alert with proof link.", {
        restaurantId,
        recipientType,
        recipientLastFour: digitsOnly(csNumber).slice(-4),
        error: error.response?.data?.error?.message || error.message,
      });
      response = await waClient.sendMessage({
        messaging_product: "whatsapp",
        to: digitsOnly(csNumber),
        type: "text",
        text: { body: `${caption}\n\nScreenshot: ${mediaUrl}` },
      }, options);
      logger.info("WhatsApp CS text fallback accepted by Meta", {
        restaurantId,
        recipientType,
        recipientLastFour: digitsOnly(csNumber).slice(-4),
        messageId: response.data?.messages?.[0]?.id || null,
      });
      return "";
    }
    logger.info("WhatsApp CS alert accepted by Meta", {
      restaurantId,
      recipientType,
      recipientLastFour: digitsOnly(csNumber).slice(-4),
      messageId: response.data?.messages?.[0]?.id || null,
    });
    return "";
  } catch (error) {
    const meta = error.response?.data;
    logger.error("WhatsApp CS notify failed:", error.message);
    if (meta) {
      logger.error("Meta API error response:", JSON.stringify(meta));
    } else if (error.response) {
      logger.error("WhatsApp HTTP status:", error.response.status, error.response.statusText);
    }
    return `CS WhatsApp notification failed: ${meta?.error?.message || error.message}`;
  }
}
const csPaymentCaption = (booking) => [
  "*Payment received — please verify*",
  "",
  `Customer: ${booking.customerName || "Customer"}`,
  `WhatsApp: +${digitsOnly(booking.customerPhone)}`,
  `Category: ${booking.bookingCategory || booking.package || "Booking"}`,
  `Package: ${booking.package || "Not recorded"}`,
  ...bookingDetailLines(booking).filter((line) => !line.startsWith("Package:")),
  `Total bill: ${moneyPk(booking.totalAmount)}`,
  `Advance due/received: ${moneyPk(booking.advanceAmount)}`,
  `Booking ID: ${booking._id}`,
  "",
  "Customer details are already saved on the Bookings page in this category section.",
  "Open Bookings → Pending payment verification to view the screenshot and verify.",
].join("\n");
const pendingBookingCaption = (booking) => {
  const advancePercent = Number(booking.advancePercent ?? fallbackAdvancePercent());
  const paymentStatus = advancePercent === 0
    ? "No advance payment required; pending staff confirmation."
    : "Payment not received yet; awaiting the advance payment.";
  return [
    "*New booking saved — payment pending*",
    "",
    "The customer has provided booking details. The booking is saved in the CRM as PENDING.",
    "",
    `Customer: ${booking.customerName || "Customer"}`,
    `WhatsApp: +${digitsOnly(booking.customerPhone)}`,
    ...bookingDetailLines(booking),
    `Total bill: ${moneyPk(booking.totalAmount)}`,
    advancePercent === 0
      ? "Advance required: Rs 0"
      : `Advance due: ${moneyPk(booking.advanceAmount)} (${advancePercent}%)`,
    `Payment status: ${paymentStatus}`,
    `Booking ID: ${booking._id}`,
    "",
    "Open Bookings → Pending payment verification to review this request.",
  ].join("\n");
};
const eventPaymentCaption = (booking, type) => [
  `*${type === "wedding" ? "Wedding" : "Corporate"} payment proof received — please verify*`,
  "",
  `Customer: ${booking.customerName || booking.answers?.contactPerson || "Customer"}`,
  `WhatsApp: +${digitsOnly(booking.customerPhone)}`,
  `Company/event: ${booking.answers?.companyName || booking.answers?.eventType || type}`,
  `Date: ${booking.acceptedAlternateDate || booking.answers?.weddingDate || booking.answers?.eventDate || "Not recorded"}`,
  `Venue: ${booking.hallName || "Not selected"}`,
  `Guests: ${booking.quotation?.guests || booking.answers?.guests || "Not recorded"}`,
  `Menu: ${booking.selectedMenuName || "Not recorded"}`,
  `Total bill: ${moneyPk(booking.quotation?.total)}`,
  `Advance due/received: ${moneyPk(booking.quotation?.advanceRequired)}`,
  `Booking ID: ${booking._id}`,
  "",
  "Customer details are saved in the matching Wedding/Corporate bookings section. Open the booking record to review the proof and verify or reject it with a reason.",
].join("\n");
const csDeclineCaption = (booking, reason) => [
  "*Advance payment not agreed*",
  "",
  `Customer: ${booking.customerName || "Customer"}`,
  `WhatsApp: +${digitsOnly(booking.customerPhone)}`,
  `Category: ${booking.bookingCategory || booking.package || "Booking"}`,
  `Package: ${booking.package || "Not recorded"}`,
  ...bookingDetailLines(booking).filter((line) => !line.startsWith("Package:")),
  `Total: ${moneyPk(booking.totalAmount)}`,
  `Advance asked: ${moneyPk(booking.advanceAmount)}`,
  `Reason: ${reason || `Customer did not agree to pay the ${booking.advancePercent ?? fallbackAdvancePercent()}% advance.`}`,
  `Booking ID: ${booking._id}`,
  "",
  "Details are already saved. Open Customer Details in CRM to handle this customer.",
].join("\n");

async function confirmAndNotify(req, booking) {
  if (!["pending", "pending_payment_verification", "confirmed"].includes(booking.status)) {
    return { error: "Only pending bookings, or confirmed bookings with a failed WhatsApp message, can be confirmed." };
  }
  if (Number(booking.advancePercent ?? fallbackAdvancePercent()) > 0 && !["advance_received", "paid"].includes(booking.paymentStatus)) {
    return { error: "Verify the customer's advance payment before confirming this booking." };
  }

  if (isRoomBooking(booking)) {
    const availability = await checkBookingCapacity(booking.toObject(), booking.restaurantId, booking._id);
    if (!availability?.available) return { error: availability?.reason || "The selected room dates are no longer available." };
  }

  booking.status = "confirmed";
  booking.confirmedAt = booking.confirmedAt || new Date();
  booking.confirmedBy = booking.confirmedBy || req.admin._id;
  const message = await bookingConfirmationText(booking);
  let sendError = "";
  try {
    await sendWhatsAppText(booking.customerPhone, message);
    booking.confirmationMessageStatus = "sent";
    booking.confirmationMessageError = "";
  } catch (error) {
    sendError = error.response?.data?.error?.message || error.message || "WhatsApp confirmation could not be sent.";
    booking.confirmationMessageStatus = "failed";
    booking.confirmationMessageError = sendError.slice(0, 500);
    logger.error("Booking confirmed, but WhatsApp confirmation failed:", sendError);
  }

  await booking.save();
  await Chat.create({
    restaurantId: booking.restaurantId,
    customerPhone: booking.customerPhone,
    customerName: booking.customerName,
    botReply: message,
    sender: "admin",
    direction: "admin_to_customer",
    source: "booking_confirmation",
    status: sendError ? "failed" : "sent",
    isBookingRelated: true,
    bookingId: booking._id,
    metadata: sendError ? { error: sendError } : {},
  });
  const reminderWarning = await scheduleBookingReminder(booking);
  if (booking) emitBooking(req, "booking_updated", booking);
  return {
    booking,
    warning: [
      sendError ? `Booking confirmed, but its WhatsApp message failed: ${sendError}. Open Chat History and resend it in Agent mode.` : "",
      reminderWarning,
    ].filter(Boolean).join(" "),
  };
}

// Services are told apart by their record (calendar key, kind, editor type), never by their name.
const roomServiceName = () => serviceOfKindSync("room")?.name || "";
const isCorporateService = (category) => Boolean(category) && templateOfNameSync(category) === "corporate";
const availabilityCategoryForPackage = (packageName, categoryName = "") => {
  const menuCategory = categoryName || menuCategoryForPackage(packageName);
  const service = findByExactName(peekCategories(), menuCategory);
  return service ? slotKeyOf(service) : menuCategory;
};
const isRoomBooking = (booking) => {
  const room = serviceOfKindSync("room");
  const category = availabilityCategoryForPackage(booking.package, booking.bookingCategory);
  return Boolean(room && category && [room.name, slotKeyOf(room)].includes(category)) ||
    Boolean(booking.roomTypeId || booking.checkOutDate);
};
const paymentPolicyCategoryFor = (booking) => {
  if (isRoomBooking(booking)) return roomServiceName();
  const category = String(booking.bookingCategory || "").trim();
  const byCalendarKey = serviceForSlotKeySync(category);
  if (byCalendarKey) return byCalendarKey.name;
  return category || menuCategoryForPackage(booking.package) || "";
};

async function checkBookingCapacity(data, restaurantId) {
  const category = availabilityCategoryForPackage(data.package, data.bookingCategory);
  if (isRoomBooking(data)) {
    if (!Number.isInteger(Number(data.numberOfPersons)) || Number(data.numberOfPersons) < 1) {
      const error = new Error("Room bookings require a positive whole-number guest count.");
      error.status = 400;
      throw error;
    }
    const checkInDate = data.bookingDate instanceof Date
      ? data.bookingDate.toISOString().slice(0, 10)
      : String(data.bookingDate || "").slice(0, 10);
    const checkOutDate = data.checkOutDate instanceof Date
      ? data.checkOutDate.toISOString().slice(0, 10)
      : String(data.checkOutDate || "").slice(0, 10);
    if (!roomDateObject(checkInDate) || !roomDateObject(checkOutDate)) {
      const error = new Error("Room bookings require valid check-in and check-out dates.");
      error.status = 400;
      throw error;
    }
    return getRoomAvailability({
      restaurantId,
      checkInDate,
      checkOutDate,
      roomTypeId: data.roomTypeId,
      rooms: data.numberOfRooms || 1,
      guests: data.numberOfPersons,
      excludeBookingId: data._id,
    });
  }
  if (isCorporateService(category) && (!data.bookingDate || !data.bookingTime)) {
    const error = new Error("Corporate bookings require a valid event date and time.");
    error.status = 400;
    throw error;
  }
  if (!category || !data.bookingDate || !data.bookingTime) return null;
  const date = new Date(data.bookingDate);
  if (Number.isNaN(date.getTime())) {
    const error = new Error("bookingDate is invalid");
    error.status = 400;
    throw error;
  }
  if (typeof data.bookingDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.bookingDate) && date.toISOString().slice(0, 10) !== data.bookingDate) {
    const error = new Error("bookingDate is not a valid calendar date");
    error.status = 400;
    throw error;
  }
  const minutes = timeToMinutes(data.bookingTime);
  if (minutes === null) {
    const error = new Error("bookingTime must be a valid 24-hour or AM/PM time");
    error.status = 400;
    throw error;
  }
  if (isCorporateService(category)) return null;
  // A service added in the CRM with no time windows has no slot capacity to check.
  if (timeSlotsFor(category, restaurantId)?.length === 0) return null;
  return checkAvailability({
    restaurantId,
    date: date.toISOString().slice(0, 10),
    time: timeString(minutes),
    persons: Number(data.numberOfPersons) || 1,
    category,
  });
}

async function scheduleBookingReminder(booking) {
  const start = new Date(booking.bookingDate);
  const mins = timeToMinutes(booking.bookingTime);
  if (Number.isNaN(start.getTime()) || mins === null) return "Reminder not scheduled: booking date/time is invalid.";
  const reminderDate = new Date(start);
  reminderDate.setUTCDate(reminderDate.getUTCDate() - 1);
  const dateString = reminderDate.toISOString().slice(0, 10);
  const time = timeString(mins);
  const reminderAt = parseReminderDateTime(dateString, time);
  if (reminderAt <= new Date()) return "Reminder not scheduled: booking is less than one day away.";
  const existing = await Reminder.findOne({ bookingId: booking._id, status: "pending" });
  if (existing) {
    await cancelJob(existing.jobId);
    existing.status = "cancelled";
    await existing.save();
  }
  const reminder = await Reminder.create({
    bookingId: booking._id,
    fromNumber: String(booking.customerPhone).replace(/\D/g, ""),
    restaurantId: booking.restaurantId,
    customerName: booking.customerName,
    reason: "booking_later",
    reminderDate: dateString,
    reminderTime: time,
    reminderAt,
    customerMessage: `Reminder: your ${booking.package} booking is tomorrow at ${booking.bookingTime}. We look forward to welcoming you to Hotel d'GATES.`,
    source: "booking_confirmation",
  });
  try {
    const job = await scheduleJob(reminder._id, reminderAt);
    reminder.jobId = String(job.id);
    await reminder.save();
    return "";
  } catch (error) {
    await Reminder.findByIdAndDelete(reminder._id);
    logger.error("Could not schedule booking reminder:", error.message);
    return `Booking confirmed, but its reminder could not be scheduled: ${error.message}`;
  }
}

async function cancelBookingReminder(booking) {
  const reminders = await Reminder.find({ bookingId: booking._id, status: "pending" });
  for (const reminder of reminders) {
    await cancelJob(reminder.jobId);
    reminder.status = "cancelled";
    await reminder.save();
  }
}

async function loyaltyForBooking(booking) {
  const category = menuCategoryForPackage(booking.package);
  const [setting, menu, visits] = await Promise.all([
    Setting.findOne({ restaurantId: booking.restaurantId }).lean(),
    category ? Menu.findOne({ restaurantId: booking.restaurantId, category }).lean() : null,
    Booking.find({ restaurantId: booking.restaurantId, status: { $in: ["checked_in", "completed"] } }).select("customerPhone package").lean(),
  ]);
  const config = menu?.loyalty || setting?.loyalty || { enabled: true, visitsForReward: 5, rewardText: "Chef Special Dessert" };
  const phone = String(booking.customerPhone || "").replace(/\D/g, "");
  const visitCount = visits.filter((visit) =>
    String(visit.customerPhone || "").replace(/\D/g, "") === phone &&
    (!category || menuCategoryForPackage(visit.package) === category)
  ).length;
  const required = config.visitsForReward || 5;
  const cycle = visitCount % required;
  const rewardEarned = Boolean(config.enabled && visitCount && cycle === 0);
  const remaining = cycle === 0 ? required : required - cycle;
  const lastTwo = visitCount % 100;
  const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[visitCount % 10] || "th";
  const message = !config.enabled ? "" : rewardEarned
    ? `Congratulations! You have earned a FREE ${config.rewardText}. Your next reward cycle starts now.`
    : `Thank you for your ${visitCount}${suffix} visit to Hotel d'GATES. You are ${remaining} more ${remaining === 1 ? "visit" : "visits"} away to enjoy '${config.rewardText}' for FREE.`;
  return { visitCount, visitsForReward: required, visitsRemaining: remaining, rewardText: config.rewardText, rewardEarned, enabled: config.enabled, message };
}

// ======================
// Get all bookings
// ======================
exports.getAllBookings = async (req, res) => {
  try {
    const restaurantId = req.admin.restaurantId;

    logger.debug(`\n📅 getAllBookings:`);
    logger.debug(`   Restaurant: ${restaurantId}`);

    const bookings = await Booking.find({
      restaurantId: restaurantId
    }).sort({ createdAt: -1 });

    logger.debug(`✅ Found ${bookings.length} bookings`);

    res.json({
      success: true,
      data: bookings
    });
  } catch (error) {
    logger.error("❌ Get All Bookings Error:", error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// Create booking (Admin)
// ======================
exports.createBooking = async (req, res) => {
  try {
    const restaurantId = req.admin.restaurantId;

    logger.debug(`\n📝 createBooking:`);
    logger.debug(`   Restaurant: ${restaurantId}`);

    const serviceProblem = await findServiceProblem(req.body.bookingCategory, { restaurantId });
    if (serviceProblem) return res.status(serviceProblem.httpStatus).json({ success: false, code: serviceProblem.code, message: serviceProblem.message });
    const availability = await checkBookingCapacity(req.body, restaurantId);
    if (availability && !availability.available) {
      return res.status(409).json({ success: false, message: availability.reason || `No ${availabilityCategoryForPackage(req.body.package, req.body.bookingCategory)} availability for this time.`, availability });
    }
    const bookingData = { ...req.body };
    const policy = await getBookingPaymentPolicyForCategory(restaurantId, paymentPolicyCategoryFor(bookingData));
    bookingData.paymentDeadlineAt = null;
    bookingData.paymentDeadlineAction = "no_action";
    bookingData.paymentDeadlineHandledAt = null;
    if (isRoomBooking(bookingData) && availability) {
      const checkIn = roomDateObject(String(bookingData.bookingDate).slice(0, 10));
      const checkOut = roomDateObject(String(bookingData.checkOutDate).slice(0, 10));
      bookingData.roomType = availability.roomType.name;
      bookingData.totalAmount = Math.round(availability.roomType.baseRate * Number(bookingData.numberOfRooms || 1) * ((checkOut - checkIn) / 86400000) * 100) / 100;
      // The hotel's own check-in time from the Rooms menu, not a time written in code.
      bookingData.bookingTime = bookingData.bookingTime || await roomCheckInBookingTime(restaurantId, roomDefaults.checkInTime);
    }
    bookingData.advancePercent = policy.advancePercent;
    bookingData.advanceAmount = calculateAdvanceAmount(bookingData.totalAmount, policy.advancePercent);
    if (policy.advancePercent === 0) bookingData.paymentStatus = "not_required";
    if (bookingData.status !== "confirmed" && bookingData.advancePercent > 0) setPaymentDeadline(bookingData, policy);
    const booking = await Booking.create({
      ...bookingData,
      restaurantId,
      handledBy: "cs_manual",
      bookingSource: bookingData.bookingSource || "in-person",
    });

    emitBooking(req, "new_booking", booking);
    const reminderWarning = booking.status === "confirmed" ? await scheduleBookingReminder(booking) : "";

    logger.debug(`✅ Booking created: ${booking._id}`);

    res.status(201).json({
      success: true,
      data: booking,
      ...(reminderWarning ? { warning: reminderWarning } : {}),
    });
  } catch (error) {
    logger.error("❌ Create Booking Error:", error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// Get booking by ID
// ======================
exports.getBookingById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid booking id" });

    logger.debug(`\n📅 getBookingById: ${id}`);

    const booking = await Booking.findOne({ _id: id, restaurantId: req.admin.restaurantId });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }

    logger.debug(`✅ Booking found: ${booking._id}`);

    res.json({
      success: true,
      data: booking
    });
  } catch (error) {
    logger.error("❌ Get Booking Error:", error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// Create booking from WhatsApp (n8n)
// ======================
// Same answer the first request got, without saving or alerting anything a second time.
const respondWithExistingBooking = async (res, booking) => {
  let payment = await paymentInstructions(booking);
  if (!payment || typeof payment !== "object") payment = unconfiguredPayment(booking);
  return res.status(200).json({
    success: true,
    duplicate: true,
    message: "Booking already saved for this request",
    data: booking,
    paymentInstructions: payment,
    payment,
  });
};

exports.createBookingFromWhatsApp = async (req, res) => {
  try {
    const { bookingData, fromNumber } = req.body;
    const restaurantId = req.restaurantId;

    if (!bookingData || !fromNumber) {
      return res.status(400).json({
        success: false,
        message: "bookingData and fromNumber are required"
      });
    }

    let parsed = bookingData;
    if (typeof bookingData === "string") {
      try {
        parsed = JSON.parse(bookingData);
      } catch (e) {
        return res.status(400).json({ success: false, message: "bookingData must be valid JSON" });
      }
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return res.status(400).json({ success: false, message: "bookingData must be an object" });
    }
    const assignedRestaurantId = parsed.restaurantId || restaurantId;
    const requestKey = String(req.body.requestKey || parsed.requestKey || "").trim().slice(0, 200);
    if (requestKey) {
      const existing = await Booking.findOne({ restaurantId: assignedRestaurantId, requestKey });
      if (existing) return respondWithExistingBooking(res, existing);
    }
    const roomBooking = isRoomBooking(parsed);
    const totalAmount = Number(parsed.totalAmount);
    if (!roomBooking && (!Number.isFinite(totalAmount) || totalAmount <= 0)) {
      return res.status(400).json({ success: false, message: "A valid menu-based totalAmount is required before creating a WhatsApp booking." });
    }
    const selectedItems = Array.isArray(parsed.selectedItems)
      ? parsed.selectedItems.map((item) => ({
          name: String(item?.name || "").trim(),
          quantity: Number.isInteger(Number(item?.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1,
          unitPrice: item?.unitPrice != null && Number.isFinite(Number(item.unitPrice)) && Number(item.unitPrice) >= 0 ? Number(item.unitPrice) : null,
          notes: String(item?.notes || "").trim(),
        })).filter((item) => item.name)
      : [];
    if (!selectedItems.length && String(parsed.package || "").trim()) {
      selectedItems.push({ name: String(parsed.package).trim(), quantity: 1, unitPrice: null, notes: "" });
    }
    const bookingDetails = Array.isArray(parsed.bookingDetails)
      ? parsed.bookingDetails.map((detail) => ({
          label: String(detail?.label || "").trim(),
          value: String(detail?.value || "").trim(),
        })).filter((detail) => detail.label && detail.value)
      : [];
    const requestedService = await resolveCategory(parsed.bookingCategory, assignedRestaurantId)
      || await resolveCategory(parsed.package, assignedRestaurantId);
    const bookingCategory = String(requestedService?.name || parsed.bookingCategory || "").trim();
    const serviceProblem = await findServiceProblem(bookingCategory, { restaurantId: assignedRestaurantId });
    if (serviceProblem) return res.status(serviceProblem.httpStatus).json({ success: false, code: serviceProblem.code, message: serviceProblem.message });
    const policyCategory = roomBooking ? roomServiceName() : bookingCategory;
    const policy = await getBookingPaymentPolicyForCategory(assignedRestaurantId, policyCategory);
    const numberOfPersons = Number(parsed.numberOfPersons ?? 1);
    const menu = await Menu.findOne({ restaurantId: assignedRestaurantId, category: policyCategory }).select("childPolicy price offers").lean();
    const childPolicySnapshot = buildChildPolicySnapshot(menu?.childPolicy, parsed, numberOfPersons);
    // The offer the customer asked for counts only while it is active and its limits allow it; otherwise the normal price applies.
    const requestedOffer = roomBooking ? null : offerRules.findOffer(menu, parsed);
    let usedOffer = null;
    let offerRefusedReason = null;
    if (requestedOffer) {
      const customerRedemptions = Number(requestedOffer.perCustomerLimit) > 0
        ? await Booking.countDocuments({ restaurantId: assignedRestaurantId, customerPhone: fromNumber, offerId: requestedOffer._id, status: { $ne: "cancelled" } })
        : 0;
      offerRefusedReason = offerRules.unusableReason(requestedOffer, { guests: numberOfPersons, customerRedemptions });
      if (!offerRefusedReason) usedOffer = requestedOffer;
    }
    const priceCheck = roomBooking ? null : checkBookingPrice({ menu, numberOfPersons, childPolicySnapshot, receivedTotal: totalAmount, offer: usedOffer });
    if (priceCheck && offerRefusedReason) priceCheck.offerRefused = offerRefusedReason;
    const payload = {
      customerId: fromNumber,
      customerName: parsed.customerName || "WhatsApp Customer",
      customerPhone: fromNumber,
      customerEmail: parsed.customerEmail || "",
      handledBy: "whatsapp-bot",
      customerLanguage: parsed.customerLanguage || detectLanguage(parsed.notes || parsed.specialRequests || ""),
      package: parsed.package || "",
      bookingCategory,
      selectedItems,
      bookingDetails,
      numberOfPersons,
      childPolicySnapshot,
      bookingDate: parsed.bookingDate,
      bookingTime: parsed.bookingTime || (roomBooking ? await roomCheckInBookingTime(assignedRestaurantId, roomDefaults.checkInTime) : ""),
      roomTypeId: parsed.roomTypeId || undefined,
      roomType: parsed.roomType || "",
      checkOutDate: parsed.checkOutDate || undefined,
      numberOfRooms: roomBooking ? Number(parsed.numberOfRooms || 1) : undefined,
      specialRequests: parsed.specialRequests || "",
      restaurantId: assignedRestaurantId,
      status: "pending",
      bookingSource: "whatsapp-bot",
      totalAmount,
      advanceAmount: calculateAdvanceAmount(totalAmount, policy.advancePercent),
      advancePercent: policy.advancePercent,
      paymentMethod: parsed.paymentMethod || "",
      paymentScreenshotUrl: "",
      paymentStatus: policy.advancePercent === 0 ? "not_required" : "unpaid",
      offerApplied: parsed.offerApplied || "",
      offerId: usedOffer ? usedOffer._id : null,
      offerSnapshot: usedOffer ? offerRules.snapshotOf(usedOffer, priceCheck) : null,
      priceCheck,
    };
    if (priceCheck && handlePriceCheck(priceCheck, { restaurantId: assignedRestaurantId, customerPhone: fromNumber, category: bookingCategory }).block) {
      return res.status(409).json({
        success: false,
        code: "PRICE_MISMATCH",
        message: "The total does not match the menu price, so the booking was not saved. Staff have been told.",
        priceCheck,
      });
    }
    const requestedDate = typeof payload.bookingDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(payload.bookingDate)
      ? payload.bookingDate.slice(0, 10)
      : payload.bookingDate && !Number.isNaN(new Date(payload.bookingDate).getTime())
        ? new Intl.DateTimeFormat("en-CA", {
          timeZone: getTimezone(),
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(payload.bookingDate))
        : "";
    if (!requestedDate) return res.status(400).json({ success: false, message: "A valid booking date is required." });
    // The customer confirmed the same booking again: answer with the booking already saved, never a second one.
    const sameOpenBooking = await findSameOpenBooking(payload);
    if (sameOpenBooking) return respondWithExistingBooking(res, sameOpenBooking);
    const serviceSetting = await Setting.findOne({ restaurantId: assignedRestaurantId }).select("serviceClosures").lean();
    let requestDates = [requestedDate];
    if (roomBooking) {
      const checkIn = roomDateObject(requestedDate);
      const checkOut = roomDateObject(String(payload.checkOutDate || "").slice(0, 10));
      if (!checkIn || !checkOut || checkOut <= checkIn) {
        return res.status(400).json({ success: false, message: "Room bookings require a valid check-out date after check-in." });
      }
      requestDates = [];
      for (const date = new Date(checkIn); date < checkOut; date.setUTCDate(date.getUTCDate() + 1)) {
        requestDates.push(date.toISOString().slice(0, 10));
      }
    }
    const closure = serviceSetting?.serviceClosures?.find((item) => requestDates.includes(item.date));
    if (closure) {
      return res.status(409).json({
        success: false,
        message: `Hotel service is closed on ${requestedDate}: ${closure.reason}`,
        closure: { date: closure.date, reason: closure.reason },
      });
    }
    const availability = await checkBookingCapacity(payload, assignedRestaurantId);
    if (availability && !availability.available) {
      return res.status(409).json({
        success: false,
        message: availability.reason || `The requested ${availabilityCategoryForPackage(payload.package, payload.bookingCategory)} time is not available.`,
        availability,
      });
    }
    if (roomBooking && availability?.roomType) {
      const checkIn = roomDateObject(String(payload.bookingDate).slice(0, 10));
      const checkOut = roomDateObject(String(payload.checkOutDate).slice(0, 10));
      const nights = (checkOut - checkIn) / 86400000;
      payload.roomType = availability.roomType.name;
      payload.totalAmount = Math.round(availability.roomType.baseRate * payload.numberOfRooms * nights * 100) / 100;
      if (payload.totalAmount <= 0) return res.status(400).json({ success: false, message: "Configure a positive room rate before taking a room booking." });
      payload.advanceAmount = calculateAdvanceAmount(payload.totalAmount, policy.advancePercent);
    }
    if (payload.advancePercent > 0) setPaymentDeadline(payload, policy);
    let booking;
    try {
      booking = await Booking.create({
        ...payload,
        ...(requestKey ? { requestKey } : {}),
        notes: parsed.notes || "",
      });
    } catch (createError) {
      // Two identical requests arrived together: the second one gets the booking the first one saved.
      if (createError?.code === 11000 && requestKey) {
        const winner = await Booking.findOne({ restaurantId: assignedRestaurantId, requestKey });
        if (winner) return respondWithExistingBooking(res, winner);
      }
      throw createError;
    }

    logger.debug("✅ Booking created:", booking._id);
    if (usedOffer) {
      // Counts the use so a limited offer stops when its limit is reached. A failed count must not lose the booking.
      Menu.updateOne({ restaurantId: assignedRestaurantId, category: policyCategory, "offers._id": usedOffer._id }, { $inc: { "offers.$.redemptions": 1 } })
        .catch((countError) => logger.warn("Could not count the offer use:", countError.message));
    }

    emitBooking(req, "new_booking", booking);
    if (booking.status === "pending") {
      void notifyCsTeam({
        caption: pendingBookingCaption(booking),
        restaurantId: assignedRestaurantId,
        scheduleType: "booking_alert",
        alertType: "booking_issue",
      }).then((warning) => {
        if (warning) logger.error("New pending booking WhatsApp alert was not sent:", warning);
      }).catch((error) => logger.error("New pending booking WhatsApp alert failed:", error.message));
    }

    let payment = await paymentInstructions(booking);
    if (!payment || typeof payment !== "object") {
      logger.error("paymentInstructions() returned empty after booking save; sending unconfigured payload");
      payment = unconfiguredPayment(booking);
    }
    if (payment.required && payment.configured) {
      // Keep a record of which account the customer was given.
      await Booking.updateOne({ _id: booking._id }, { $set: { paymentAccountSnapshot: accountSnapshot(payment) } })
        .catch((error) => logger.warn(`Could not save the payment account snapshot: ${error.message}`));
    }

    res.status(201).json({
      success: true,
      message: "Booking created from WhatsApp AI",
      data: booking,
      paymentInstructions: payment,
      payment,
    });

  } catch (error) {
    logger.error("❌ Create Booking from WhatsApp Error:", error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// Update booking status only (quick confirm/cancel)
// ======================
exports.updateBookingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid booking id" });
    const { status, remarks = "" } = req.body;
    const statuses = ["pending", "pending_payment_verification", "confirmed", "checked_in", "completed", "cancelled", "no_show"];
    if (!statuses.includes(status)) return res.status(400).json({ success: false, message: `status must be one of: ${statuses.join(", ")}` });

    logger.debug(`\n📅 updateBookingStatus:`);
    logger.debug(`   ID: ${id}`);
    logger.debug(`   Status: ${status}`);

    const booking = await Booking.findOne({ _id: id, restaurantId: req.admin.restaurantId });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    // A cancellation needs a real reason: one from the hotel's list or text of at least 5 characters (step P5.4).
    let cancellationReason = String(remarks || "").trim();
    if (status === "cancelled") {
      try { cancellationReason = validateReason(cancellationReason); } catch (error) {
        return sendCaughtError(req, res, error);
      }
    }
    if (status === "confirmed") {
      const result = await confirmAndNotify(req, booking);
      if (result.error) return res.status(409).json({ success: false, message: result.error, data: booking });
      return res.json({ success: true, data: result.booking, ...(result.warning ? { warning: result.warning } : {}) });
    }
    const previousStatus = booking.status;
    booking.status = status;
    if (String(remarks || "").trim()) booking.csRemarks = String(remarks).trim().slice(0, 1000);
    if (status === "cancelled" && previousStatus !== "cancelled") {
      booking.cancellationReason = cancellationReason;
      booking.statusBeforeCancellation = previousStatus;
      booking.paymentStatusBeforeCancellation = "";
      booking.cancelledBy = { type: "staff", id: String(req.admin._id), name: req.admin.name || req.admin.email || "" };
    }
    if (status === "cancelled" && ["verifying", "proof_received", "unpaid", "payment_declined"].includes(booking.paymentStatus)) {
      if (previousStatus !== "cancelled") booking.paymentStatusBeforeCancellation = booking.paymentStatus;
      booking.paymentStatus = "rejected";
      booking.paymentDeclineReason = cancellationReason.slice(0, 500);
    }
    let cancellationWarning = "";
    let cancellationMessage = "";
    // A staff cancellation whose message never went out ("failed", or stuck on "not_sent") can be sent again.
    const messageStillOwed = booking.cancellationMessageStatus === "failed" ||
      (booking.cancellationMessageStatus === "not_sent" && booking.cancelledBy?.type === "staff");
    const shouldNotifyCancellation = status === "cancelled" &&
      (previousStatus !== "cancelled" || messageStillOwed);
    if (status === "cancelled" && previousStatus !== "cancelled") {
      booking.cancellationMessageStatus = "not_sent";
      booking.cancellationMessageError = "";
    }
    await booking.save();

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }

    if (status === "cancelled") {
      await cancelBookingReminder(booking);
      if (previousStatus !== "cancelled") {
        void notifyDashboard(req, booking, "booking_cancelled", "Booking cancelled", `${booking.customerName || "Customer"} · ${booking.package || "Booking"}`);
      }
      if (shouldNotifyCancellation) {
        cancellationMessage = await buildCustomerCancellationMessage(booking.customerLanguage, cancellationReason, { restaurantId: booking.restaurantId });
        try {
          await sendWhatsAppText(booking.customerPhone, cancellationMessage);
          booking.cancellationMessageStatus = "sent";
          booking.cancellationMessageError = "";
        } catch (error) {
          cancellationWarning = error.response?.data?.error?.message || error.message || "WhatsApp cancellation message could not be sent.";
          booking.cancellationMessageStatus = "failed";
          booking.cancellationMessageError = cancellationWarning.slice(0, 500);
          logger.error(`Booking ${booking._id} was cancelled, but the customer WhatsApp message failed:`, cancellationWarning);
        }
        await booking.save();
        try {
          const cancellationChat = await Chat.create({
            restaurantId: booking.restaurantId,
            customerPhone: booking.customerPhone,
            customerName: booking.customerName,
            botReply: cancellationMessage,
            sender: "admin",
            direction: "admin_to_customer",
            source: "booking_cancellation",
            status: cancellationWarning ? "failed" : "sent",
            isBookingRelated: true,
            bookingId: booking._id,
            metadata: cancellationWarning ? { error: cancellationWarning } : {},
          });
          req.app.get("io")?.to("chat-admins").emit("whatsapp-new-message", {
            phone: booking.customerPhone.replace(/\D/g, ""),
            customerName: booking.customerName,
            botReply: cancellationMessage,
            sender: "admin",
            isBot: false,
            timestamp: cancellationChat.createdAt,
            chatId: cancellationChat._id,
          });
        } catch (error) {
          const historyError = `Cancellation message history could not be saved: ${error.message}`;
          cancellationWarning = [cancellationWarning, historyError].filter(Boolean).join(" ");
          logger.error(`Booking ${booking._id} cancellation message history save failed:`, error.message);
        }
      }
    }
    if (booking) emitBooking(req, "booking_updated", booking);

    logger.debug(`✅ Booking status updated: ${booking._id}`);

    res.json({
      success: true,
      data: booking,
      ...(cancellationWarning ? {
        warning: `Booking was cancelled, but the customer WhatsApp message could not be sent: ${cancellationWarning}. Open Chat History to send it manually.`,
      } : {}),
    });
  } catch (error) {
    logger.error("❌ Update Booking Status Error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.confirmBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid booking id" });
    const booking = await Booking.findOne({ _id: req.params.id, restaurantId: req.admin.restaurantId });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (booking.status === "confirmed" && booking.confirmationMessageStatus !== "failed") {
      return res.status(409).json({ success: false, message: "This booking is already confirmed and its WhatsApp message was sent." });
    }
    const result = await confirmAndNotify(req, booking);
    if (result.error) return res.status(409).json({ success: false, message: result.error });
    res.json({ success: true, data: result.booking, ...(result.warning ? { warning: result.warning } : {}) });
  } catch (error) {
    logger.error("confirmBooking error:", error);
    sendCaughtError(req, res, error);
  }
};

// PATCH /bookings/:id/restore - a cancelled booking goes back to the status it had before it was cancelled.
exports.restoreBooking = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid booking id" });
    const booking = await Booking.findOne({ _id: req.params.id, restaurantId: req.admin.restaurantId });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (booking.status !== "cancelled") return res.status(409).json({ success: false, message: "Only a cancelled booking can be restored." });
    const legacy = legacyPaymentRestore(booking);
    const status = legacy ? legacy.status : statusToRestore(booking);
    // A booking that is still to come takes its place again, so the slot or room must still be free.
    const day = booking.bookingDate ? new Date(booking.bookingDate).toISOString().slice(0, 10) : "";
    if (holdsSlot(status) && day && day >= todayKey(new Date(), getTimezone(booking.restaurantId))) {
      const availability = await checkBookingCapacity(booking.toObject(), booking.restaurantId);
      if (availability && !availability.available) {
        return res.status(409).json({
          success: false,
          message: `This booking cannot be restored: ${availability.reason || "its time is no longer free"}. Change its date or time first, then restore it.`,
          availability,
        });
      }
    }
    booking.status = status;
    if (legacy) {
      booking.paymentStatus = legacy.paymentStatus;
      booking.paymentDeclineReason = "";
    } else if (booking.paymentStatusBeforeCancellation) {
      if (booking.paymentDeclineReason === String(booking.cancellationReason || "").slice(0, 500)) booking.paymentDeclineReason = "";
      booking.paymentStatus = booking.paymentStatusBeforeCancellation;
    }
    booking.statusBeforeCancellation = "";
    booking.paymentStatusBeforeCancellation = "";
    booking.cancellationReason = "";
    booking.cancelledBy = { type: "", id: "", name: "" };
    await booking.save();
    const warning = status === "confirmed" ? await scheduleBookingReminder(booking) : "";
    void notifyDashboard(req, booking, "booking_changed", "Booking restored", `${booking.customerName || "Customer"} · ${booking.package || "Booking"}`);
    emitBooking(req, "booking_updated", booking);
    res.json({ success: true, data: booking, ...(warning ? { warning } : {}) });
  } catch (error) {
    logger.error("restoreBooking error:", error);
    sendCaughtError(req, res, error);
  }
};

// Sends the customer the update after staff change their booking, and keeps it in the chat history.
// Returns a warning for staff when the message could not be sent.
async function sendBookingUpdate(req, booking, changes) {
  let message = "";
  let warning = "";
  try {
    message = await customerUpdateMessage({
      booking,
      changes,
      detailLines: [...bookingDetailLines(booking), `Total bill: ${moneyPk(booking.totalAmount)}`, `Advance: ${moneyPk(booking.advanceAmount)}`],
    });
    await sendWhatsAppText(booking.customerPhone, message);
  } catch (error) {
    const reason = error.response?.data?.error?.message || error.message || "unknown error";
    warning = `The booking was saved, but the update message to the customer could not be sent: ${reason}. Open Chat History to send it manually.`;
    logger.error(`Booking ${booking._id} update message failed:`, reason);
  }
  if (!message) return warning;
  try {
    const chat = await Chat.create({
      restaurantId: booking.restaurantId,
      customerPhone: booking.customerPhone,
      customerName: booking.customerName,
      botReply: message,
      sender: "admin",
      direction: "admin_to_customer",
      source: "booking_update",
      status: warning ? "failed" : "sent",
      isBookingRelated: true,
      bookingId: booking._id,
      metadata: warning ? { error: warning } : {},
    });
    req.app.get("io")?.to("chat-admins").emit("whatsapp-new-message", {
      phone: String(booking.customerPhone).replace(/\D/g, ""),
      customerName: booking.customerName,
      botReply: message,
      sender: "admin",
      isBot: false,
      timestamp: chat.createdAt,
      chatId: chat._id,
    });
  } catch (error) {
    logger.error(`Booking ${booking._id} update message history save failed:`, error.message);
  }
  return warning;
}

// ======================
// Update full booking details (CRM edit)
// ======================
exports.updateBooking = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid booking id" });

    const allowedFields = [
      "customerName",
      "customerEmail",
      "customerPhone",
      "package",
      "numberOfPersons",
      "bookingDate",
      "bookingTime",
      "roomTypeId",
      "roomType",
      "checkOutDate",
      "numberOfRooms",
      "specialRequests",
      "notes", "csRemarks", "totalAmount", "advanceAmount", "paymentMethod", "offerApplied",
      "bookingCategory", "selectedItems", "bookingDetails", "handledBy", "paymentStatus",
    ];

    const updateData = {};
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        updateData[field] = req.body[field];
      }
    });
    // An empty form field means "none": an empty room id or check-out date cannot be stored as one.
    for (const field of ["roomTypeId", "checkOutDate"]) if (updateData[field] === "") updateData[field] = null;
    logger.debug(`\n✏️ updateBooking:`);
    logger.debug(`   ID: ${id}`);
    logger.debug(`   Fields:`, updateData);

    const existingBooking = await Booking.findOne({ _id: id, restaurantId: req.admin.restaurantId });
    if (!existingBooking) return res.status(404).json({ success: false, message: "Booking not found" });
    const availabilityData = { ...existingBooking.toObject(), ...updateData };
    if (updateData.numberOfPersons !== undefined && existingBooking.childPolicySnapshot?.enabled) {
      const newGuestCount = Number(updateData.numberOfPersons);
      if (!Number.isInteger(newGuestCount) || newGuestCount < 1 || newGuestCount < existingBooking.childPolicySnapshot.childrenUnderAge) {
        return res.status(400).json({ success: false, message: "Guest count must include all recorded children under the child-policy age." });
      }
      updateData.numberOfPersons = newGuestCount;
      availabilityData.numberOfPersons = newGuestCount;
    }
    // A new guest count changes the price. Unless staff typed a different total, the total follows the guests.
    let priceWarning = "";
    const personsChanged = updateData.numberOfPersons !== undefined && Number(updateData.numberOfPersons) !== Number(existingBooking.numberOfPersons);
    const staffSetTotal = updateData.totalAmount !== undefined && Number(updateData.totalAmount) !== Number(existingBooking.totalAmount);
    const sameService = (updateData.bookingCategory === undefined || updateData.bookingCategory === existingBooking.bookingCategory)
      && (updateData.package === undefined || updateData.package === existingBooking.package);
    if (personsChanged && !staffSetTotal && sameService && !isRoomBooking(availabilityData)) {
      const menu = existingBooking.bookingCategory
        ? await Menu.findOne({ restaurantId: req.admin.restaurantId, category: existingBooking.bookingCategory }).select("childPolicy price offers").lean()
        : null;
      const newTotal = recalculatedTotal({ booking: existingBooking, newPersons: updateData.numberOfPersons, menu });
      if (newTotal === null) priceWarning = "The guest count changed, but this service has no per-person menu price, so the total was not changed. Check the total and save again.";
      else updateData.totalAmount = newTotal;
    }
    const availability = await checkBookingCapacity(availabilityData, req.admin.restaurantId, id);
    if (availability && !availability.available) {
      return res.status(409).json({ success: false, message: availability.reason || "The selected availability is no longer open.", availability });
    }
    if (isRoomBooking(availabilityData) && availability) {
      const checkIn = roomDateObject(availabilityData.bookingDate instanceof Date ? availabilityData.bookingDate.toISOString().slice(0, 10) : String(availabilityData.bookingDate).slice(0, 10));
      const checkOut = roomDateObject(availabilityData.checkOutDate instanceof Date ? availabilityData.checkOutDate.toISOString().slice(0, 10) : String(availabilityData.checkOutDate).slice(0, 10));
      const totalAmount = Math.round(availability.roomType.baseRate * Number(availabilityData.numberOfRooms || 1) * ((checkOut - checkIn) / 86400000) * 100) / 100;
      updateData.roomType = availability.roomType.name;
      updateData.totalAmount = totalAmount;
    }
    if (updateData.totalAmount !== undefined) {
      const advancePercent = Number(existingBooking.advancePercent ?? fallbackAdvancePercent());
      updateData.advancePercent = advancePercent;
      updateData.advanceAmount = calculateAdvanceAmount(updateData.totalAmount, advancePercent);
      if (advancePercent === 0 && ["unpaid", "payment_declined"].includes(existingBooking.paymentStatus)) {
        updateData.paymentStatus = "not_required";
      }
    }
    const booking = await Booking.findOneAndUpdate(
      { _id: id, restaurantId: req.admin.restaurantId },
      updateData,
      { returnDocument: 'after', runValidators: true }
    );

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found"
      });
    }

    if (booking.status === "confirmed") await scheduleBookingReminder(booking);
    if (booking.status === "cancelled") await cancelBookingReminder(booking);
    emitBooking(req, "booking_updated", booking);

    logger.debug(`✅ Booking fully updated: ${booking._id}`);

    // The customer hears about every change that matters to them, with the booking as it is now and its status.
    const changes = changeLines(existingBooking.toObject(), booking.toObject(), { date: formatPkDate, money: moneyPk });
    const wantsMessage = req.body.notifyCustomer !== false && booking.status !== "cancelled" && Boolean(booking.customerPhone);
    const customerWarning = changes.length && wantsMessage ? await sendBookingUpdate(req, booking, changes) : "";
    res.json({
      success: true,
      data: booking,
      customerNotified: Boolean(changes.length && wantsMessage && !customerWarning),
      ...(priceWarning || customerWarning ? { warning: [priceWarning, customerWarning].filter(Boolean).join(" ") } : {}),
    });
  } catch (error) {
    logger.error("❌ Update Booking Error:", error);
    sendCaughtError(req, res, error);
  }
};

// Downloads one WhatsApp media file. Errors carry the HTTP status the caller should answer with.
const downloadIncomingMedia = async ({ mediaId, mediaType }) => {
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const accessToken = readEnv("WHATSAPP_ACCESS_TOKEN") || readEnv("WHATSAPP_TOKEN");
  if (!accessToken) throw fail(503, "WhatsApp media and Cloudinary upload credentials must be configured to save incoming media.");
  const media = await waClient.getMedia(mediaId, { accessToken });
  if (typeof media.data?.url !== "string" || !media.data.url.startsWith("https://")) throw fail(502, "WhatsApp did not provide a valid media URL.");
  const file = await axios.get(media.data.url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    responseType: "arraybuffer",
    maxContentLength: 10 * 1024 * 1024,
    maxBodyLength: 10 * 1024 * 1024,
  });
  const contentType = String(file.headers["content-type"] || "").split(";")[0].toLowerCase();
  const expectedType = mediaType === "document" ? contentType === "application/pdf" : contentType.startsWith(`${mediaType}/`);
  if (!expectedType) throw fail(415, `WhatsApp media content does not match the declared ${mediaType} type.`);
  return { buffer: Buffer.from(file.data), contentType, filename: String(media.data.filename || "") };
};

exports.capturePaymentScreenshot = async (req, res) => {
  try {
    const { url, mediaId, customerPhone, caption = "" } = req.body;
    const restaurantId = req.restaurantId;
    const mediaType = String(req.body.mediaType || "image").toLowerCase();
    const saveOnly = req.body.saveOnly === true;
    if (!["image", "video", "audio", "document"].includes(mediaType)) {
      return res.status(400).json({ success: false, message: "Unsupported WhatsApp media type" });
    }
    if (!mediaId && (typeof url !== "string" || !/^https?:\/\/\S+$/i.test(url))) {
      return res.status(400).json({ success: false, message: "A valid media URL or WhatsApp mediaId is required" });
    }
    const phone = String(customerPhone || "").replace(/\D/g, "");
    if (phone.length < 7) return res.status(400).json({ success: false, message: "A valid customerPhone is required" });
    const paymentProofType = ["image", "document"].includes(mediaType);
    let latestChat;
    let proofWasRequested = Boolean(req.params.id);
    if (paymentProofType && !req.params.id) {
      // saveOnly suppresses bot replies; a requested payment proof must still be matched and alerted.
      const phoneTail = phone.slice(-7);
      const phonePattern = new RegExp(phoneTail.split("").join("[^0-9]*") + "$");
      latestChat = await Chat.findOne({
        restaurantId,
        customerPhone: { $regex: phonePattern },
        botReply: { $ne: "" },
      }).sort({ createdAt: -1 }).select("customerMessage botReply createdAt").lean();
      proofWasRequested = isRecentPaymentProofRequest(latestChat?.botReply, latestChat?.createdAt);
    }
    // P2.7: when AI reading is on, the picture itself decides whether it is a payment proof, not the bot's earlier wording.
    const proofSettings = await paymentProof.getProofSettings(restaurantId);
    let downloadedMedia = null;
    let proofReading = null;
    let proofDecision = "legacy";
    if (proofSettings.aiEnabled && paymentProofType && mediaId && !req.params.id && !saveOnly) {
      try {
        downloadedMedia = await downloadIncomingMedia({ mediaId, mediaType });
        proofReading = await paymentProof.readProof({ buffer: downloadedMedia.buffer, mime: downloadedMedia.contentType, settings: proofSettings, restaurantId });
      } catch (error) {
        logger.warn(`Payment proof pre-read failed, using the older rule: ${error.message}`);
      }
      if (proofReading) {
        proofDecision = paymentProof.decide(proofReading, proofSettings);
        if (proofDecision === "attach") proofWasRequested = true;
        else if (proofDecision === "not_payment") proofWasRequested = false;
      }
    }
    let booking;
    let weddingBooking;
    let corporateBooking;
    let ambiguousProofBooking = false;
    if (paymentProofType && !saveOnly && req.params.id) {
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid booking id" });
      booking = await Booking.findOne({ _id: req.params.id, restaurantId });
    } else if (paymentProofType && proofWasRequested) {
      const [candidates, weddingCandidates, corporateCandidates] = await Promise.all([
        Booking.find({ restaurantId, status: { $in: ["pending", "pending_payment_verification"] } }).sort({ createdAt: -1 }).limit(100),
        WeddingBooking.find({ restaurantId, bookingType: "wedding", paymentVerified: false, stage: { $in: ["proposal", "advance_payment", "agreement", "cs_verification"] } }).sort({ createdAt: -1 }).limit(100),
        WeddingBooking.find({ restaurantId, bookingType: "corporate", paymentVerified: false, stage: { $in: ["proposal", "advance_payment", "agreement", "cs_verification"] } }).sort({ createdAt: -1 }).limit(100),
      ]);
      booking = candidates.find((candidate) => matchPhone(candidate.customerPhone, phone));
      weddingBooking = weddingCandidates.find((candidate) => matchPhone(candidate.customerPhone, phone));
      corporateBooking = corporateCandidates.find((candidate) => matchPhone(candidate.customerPhone, phone));
      const allMatches = [
        ...candidates.filter((candidate) => matchPhone(candidate.customerPhone, phone)),
        ...weddingCandidates.filter((candidate) => matchPhone(candidate.customerPhone, phone)),
        ...corporateCandidates.filter((candidate) => matchPhone(candidate.customerPhone, phone)),
      ].sort((a, b) => b.createdAt - a.createdAt);
      const chosen = paymentProof.pickBooking(allMatches, proofReading, proofSettings.amountTolerance);
      ambiguousProofBooking = chosen.ambiguous;
      const matches = chosen.booking ? [chosen.booking] : [];
      booking = matches[0] instanceof Booking ? matches[0] : null;
      weddingBooking = matches[0] instanceof WeddingBooking && matches[0].bookingType === "wedding" ? matches[0] : null;
      corporateBooking = matches[0] instanceof WeddingBooking && matches[0].bookingType === "corporate" ? matches[0] : null;
    }
    if (paymentProofType && req.params.id && !booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (booking && !["pending", "pending_payment_verification"].includes(booking.status)) return res.status(409).json({ success: false, message: "Payment screenshot can only be attached to a pending booking" });
    if (weddingBooking?.paymentVerified) return res.status(409).json({ success: false, message: "This wedding advance has already been verified." });
    if (corporateBooking?.paymentVerified) return res.status(409).json({ success: false, message: "This corporate advance has already been verified." });
    const attachedBooking = booking || weddingBooking || corporateBooking;

    let screenshotUrl = url;
    let mediaFilename = "";
    if (mediaId) {
      const whatsAppAccessToken = readEnv("WHATSAPP_ACCESS_TOKEN") || readEnv("WHATSAPP_TOKEN");
      const requiredConfig = [
        whatsAppAccessToken,
        process.env.CLOUDINARY_CLOUD_NAME,
        process.env.CLOUDINARY_API_KEY,
        process.env.CLOUDINARY_API_SECRET,
      ];
      if (requiredConfig.some((value) => !value)) {
        return res.status(503).json({ success: false, message: "WhatsApp media and Cloudinary upload credentials must be configured to save incoming media." });
      }
      let image;
      try {
        const item = downloadedMedia || await downloadIncomingMedia({ mediaId, mediaType });
        downloadedMedia = item;
        mediaFilename = item.filename;
        image = { data: item.buffer };
      } catch (error) {
        if (error.status) return res.status(error.status).json({ success: false, message: error.message });
        throw error;
      }
      cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
      });
      const resourceType = mediaType === "image" ? "image" : mediaType === "video" ? "video" : "raw";
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          resource_type: resourceType,
          folder: attachedBooking ? "hotel-crm/payments" : "hotel-crm/customer-media",
          ...(mediaType === "document" && mediaFilename ? { use_filename: true, unique_filename: true, filename_override: mediaFilename } : {}),
        }, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        });
        stream.end(Buffer.from(image.data));
      });
      screenshotUrl = uploaded.secure_url;
    }

    // P2.7: compare the reading with the booking and keep the result next to the screenshot.
    let proofRecord = null;
    if (attachedBooking && downloadedMedia) {
      try {
        const hash = paymentProof.imageHash(downloadedMedia.buffer);
        const accounts = await paymentProof.loadAccounts(restaurantId);
        const checks = proofReading ? paymentProof.runChecks({ extraction: proofReading, booking: attachedBooking, accounts, settings: proofSettings }) : null;
        const duplicate = await paymentProof.findDuplicate({ restaurantId, hash, transactionId: proofReading?.transactionId, excludeId: attachedBooking._id });
        proofRecord = paymentProof.buildRecord({ extraction: proofReading, checks, duplicate, hash, decision: proofDecision, ambiguous: ambiguousProofBooking });
      } catch (error) {
        logger.warn(`Payment proof checks failed: ${error.message}`);
      }
    }
    if (booking) {
      if (proofRecord) booking.paymentProofCheck = proofRecord;
      booking.paymentScreenshotUrl = screenshotUrl;
      booking.paymentStatus = "proof_received";
      booking.status = "pending_payment_verification";
      // The proof is forwarded to CS immediately, so no extra customer confirmation is needed.
      booking.paymentProofConfirmedByCustomer = true;
      if (caption) booking.customerLanguage = detectLanguage(caption, booking.customerLanguage);
      await booking.save();
    } else if (weddingBooking) {
      if (proofRecord) weddingBooking.paymentProofCheck = proofRecord;
      weddingBooking.paymentProofUrl = screenshotUrl;
      weddingBooking.paymentProofConfirmedByCustomer = true;
      weddingBooking.paymentStatus = "proof_received";
      weddingBooking.paymentVerified = false;
      weddingBooking.awaitingAdvancePayment = false;
      if (weddingBooking.stage !== "cs_verification") {
        weddingBooking.stage = "cs_verification";
        weddingBooking.stageHistory.push({
          stage: "cs_verification",
          actorName: "WhatsApp AI",
          note: "Customer payment proof received; awaiting customer confirmation and CS verification.",
        });
      }
      await weddingBooking.save();
    } else if (corporateBooking) {
      if (proofRecord) corporateBooking.paymentProofCheck = proofRecord;
      corporateBooking.paymentProofUrl = screenshotUrl;
      corporateBooking.paymentProofConfirmedByCustomer = true;
      corporateBooking.paymentStatus = "proof_received";
      corporateBooking.paymentVerified = false;
      if (corporateBooking.stage !== "cs_verification") {
        corporateBooking.stage = "cs_verification";
        corporateBooking.stageHistory.push({
          stage: "cs_verification",
          actorName: "WhatsApp AI",
          note: "Customer payment proof received; awaiting customer confirmation and CS verification.",
        });
      }
      await corporateBooking.save();
    }
    if (attachedBooking) {
      const bookingName = attachedBooking.package || attachedBooking.selectedMenuName || attachedBooking.packageName ||
        (attachedBooking.bookingType === "wedding" ? "Wedding booking" :
          attachedBooking.bookingType === "corporate" ? "Corporate booking" : "Booking");
      const amount = Number(attachedBooking.advanceAmount || attachedBooking.quotation?.advanceRequired || 0);
      void publishDashboardNotification(req, {
        restaurantId: attachedBooking.restaurantId,
        sourceKey: `payment_proof_received:${attachedBooking._id}:${Date.now()}`,
        type: "payment_proof_received",
        title: "Customer sent payment proof",
        message: `${attachedBooking.customerName || "Customer"} · ${bookingName}${amount ? ` · Rs ${amount.toLocaleString("en-PK")}` : ""}`,
        entityType: "booking",
        entityId: String(attachedBooking._id),
      }).catch((error) => logger.error("Dashboard payment proof notification failed:", error));
    }
    await Chat.create({
      restaurantId,
      customerPhone: attachedBooking?.customerPhone || phone,
      customerName: attachedBooking?.customerName || "WhatsApp Customer",
      customerMessage: String(caption).slice(0, 1000),
      messageType: mediaType,
      mediaUrl: screenshotUrl,
      sender: "customer",
      direction: "customer_to_bot",
      source: attachedBooking ? "whatsapp_payment_proof" : "whatsapp_customer_media",
      status: "received",
      isBookingRelated: Boolean(attachedBooking),
      bookingId: booking?._id || null,
      metadata: weddingBooking ? { weddingBookingId: String(weddingBooking._id), paymentProofUrl: screenshotUrl }
        : corporateBooking ? { corporateBookingId: String(corporateBooking._id), bookingType: "corporate", paymentProofUrl: screenshotUrl } : {},
    });

    const io = req.app.get("io");
    let sendPaymentAlert = false;
    if (attachedBooking) {
      try {
        const settings = await getSupportSettings(restaurantId);
        sendPaymentAlert = isSupportTypeAvailable(settings, "payment_alert");
      } catch (error) {
        logger.error("Could not check payment-alert schedule:", error.message);
      }
    }
    if (io) {
      if (attachedBooking && sendPaymentAlert) io.to("chat-admins").emit("payment_screenshot_received", { restaurantId, booking: attachedBooking, bookingType: corporateBooking ? "corporate" : weddingBooking ? "wedding" : "standard" });
      io.to("chat-admins").emit("whatsapp-new-message", {
        phone: attachedBooking?.customerPhone || phone,
        customerName: attachedBooking?.customerName || "WhatsApp Customer",
        customerMessage: String(caption).slice(0, 1000),
        mediaUrl: screenshotUrl,
        mediaType,
        sender: "customer",
        timestamp: new Date(),
      });
    }
    if (booking) emitBooking(req, "booking_updated", booking);
    if (weddingBooking) {
      const io = req.app.get("io");
      if (io) io.to("chat-admins").emit("wedding_booking_updated", { bookingId: weddingBooking._id, restaurantId, booking: weddingBooking });
    }
    if (corporateBooking) {
      const io = req.app.get("io");
      if (io) io.to("chat-admins").emit("corporate_booking_updated", { bookingId: corporateBooking._id, restaurantId, booking: corporateBooking });
    }
    const previousMessage = latestChat?.customerMessage || latestChat?.botReply || "";
    const language = detectLanguage(
      caption,
      attachedBooking?.customerLanguage || detectLanguage(previousMessage, "en"),
    );
    let csWarning = "";
    let csNotificationSkipped = false;
    if (attachedBooking) {
      try {
        const notifyResult = await notifyCsTeam({
          caption: [booking ? csPaymentCaption(booking) : eventPaymentCaption(attachedBooking, corporateBooking ? "corporate" : "wedding"), ...paymentProof.alertLines(proofRecord)].join("\n"),
          mediaUrl: screenshotUrl,
          mediaType: mediaType === "document" ? "document" : "image",
          mediaFilename,
          restaurantId,
          scheduleType: "payment_alert",
          alertType: "payment_alert",
        });
        csNotificationSkipped = notifyResult === null;
        csWarning = notifyResult || "";
      } catch (error) {
        csWarning = `Proof was saved, but the CS WhatsApp notification failed: ${error.response?.data?.error?.message || error.message}`;
        logger.error(csWarning);
      }
    }
    let humanSupportAvailable = false;
    if (!saveOnly && !attachedBooking) {
      try {
        const settings = await getSupportSettings(restaurantId);
        humanSupportAvailable = isSupportTypeAvailable(settings, "human_request");
      } catch (error) {
        logger.error("Could not check human-support availability for media reply:", error.message);
      }
    }
    const customerReply = attachedBooking
      ? (csWarning
        ? await customerCsNotifyFailureText(language, restaurantId)
        : csNotificationSkipped ? await proofSavedForSupportHoursText(language, restaurantId) : await proofReceivedText(language, restaurantId))
      : saveOnly
        ? (await renderMessage("media_saved_for_team", language, {}, { restaurantId })).text
        : await mediaUnreadableReply(language, mediaType, humanSupportAvailable, { restaurantId });
    if (!saveOnly) {
      await Chat.create({
        restaurantId,
        customerPhone: attachedBooking?.customerPhone || phone,
        customerName: attachedBooking?.customerName || "WhatsApp Customer",
        botReply: customerReply,
        sender: "bot",
        direction: "bot_to_customer",
        source: attachedBooking ? "payment_proof_received" : "whatsapp_media_unreadable",
        status: "sent",
        isBookingRelated: Boolean(attachedBooking),
        bookingId: booking?._id || null,
      }).catch((error) => logger.error("Customer media reply log failed:", error.message));
    }
    res.json({
      success: true,
      attachedToBooking: Boolean(attachedBooking),
      needsCustomerConfirmation: false,
      ...(csWarning ? { warning: csWarning } : {}),
      customerReply,
      bookingType: corporateBooking ? "corporate" : weddingBooking ? "wedding" : booking ? "standard" : null,
      data: attachedBooking || null,
      screenshotUrl,
    });
  } catch (error) {
    logger.error("capturePaymentScreenshot error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.verifyPayment = async (req, res) => {
  try {
    const { advanceAmount, paymentMethod } = req.body;
    if (advanceAmount !== undefined && (!Number.isFinite(Number(advanceAmount)) || Number(advanceAmount) < 0)) {
      return res.status(400).json({ success: false, message: "advanceAmount must be a non-negative number" });
    }
    if (paymentMethod !== undefined && typeof paymentMethod !== "string") return res.status(400).json({ success: false, message: "paymentMethod must be a string" });
    const booking = await Booking.findOne({ _id: req.params.id, restaurantId: req.admin.restaurantId });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (booking.handledBy === "whatsapp-bot" && !booking.paymentProofConfirmedByCustomer) {
      return res.status(409).json({ success: false, message: "Wait for the customer to confirm the submitted payment proof before verification." });
    }
    if (!["pending", "pending_payment_verification"].includes(booking.status) || !["verifying", "proof_received"].includes(booking.paymentStatus) || !booking.paymentScreenshotUrl) {
      return res.status(409).json({ success: false, message: "A pending booking with a submitted payment proof is required before payment can be verified." });
    }
    booking.paymentStatus = "advance_received";
    if (advanceAmount !== undefined) booking.advanceAmount = Number(advanceAmount);
    if (paymentMethod !== undefined) booking.paymentMethod = paymentMethod.trim();
    booking.paymentVerifiedBy = req.admin._id;
    booking.paymentVerifiedAt = new Date();
    await booking.save();
    const result = await confirmAndNotify(req, booking);
    if (result.error) {
      emitBooking(req, "booking_updated", booking);
      return res.json({ success: true, data: booking, warning: `Payment verified, but confirmation could not be sent: ${result.error}` });
    }
    res.json({
      success: true,
      data: result.booking,
      message: "Payment verified. Booking confirmed and WhatsApp confirmation sent to the customer.",
      ...(result.warning ? { warning: result.warning } : {}),
    });
  } catch (error) {
    logger.error("verifyPayment error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.checkInBooking = async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, restaurantId: req.admin.restaurantId });
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });
    if (!["confirmed", "checked_in"].includes(booking.status)) return res.status(409).json({ success: false, message: "Only confirmed bookings can be checked in" });
    booking.status = "checked_in";
    booking.checkedInAt = booking.checkedInAt || new Date();
    await booking.save();
    const loyalty = await loyaltyForBooking(booking);
    emitBooking(req, "booking_updated", booking);
    res.json({ success: true, data: booking, loyalty });
  } catch (error) {
    logger.error("checkInBooking error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.sendTodayBookingFollowUp = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid booking id." });
    }
    const { message, sourceType = "booking" } = req.body;
    const cleanMessage = String(message || "").trim();
    if (!cleanMessage) return res.status(400).json({ success: false, message: "Write a message before sending." });
    if (cleanMessage.length > 4096) return res.status(400).json({ success: false, message: "Message must be 4096 characters or fewer." });
    if (!["booking", "wedding", "corporate"].includes(sourceType)) {
      return res.status(400).json({ success: false, message: "Invalid booking type." });
    }

    const timezone = getTimezone();
    const dateKey = (value) => {
      if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
      if (!value) return "";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(date);
      return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
    };
    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;

    let booking;
    let eventDate;
    if (sourceType === "booking") {
      booking = await Booking.findOne({
        _id: req.params.id, restaurantId: req.admin.restaurantId, status: "confirmed",
      });
      eventDate = booking?.bookingDate;
    } else {
      booking = await WeddingBooking.findOne({
        _id: req.params.id,
        restaurantId: req.admin.restaurantId,
        bookingType: sourceType,
        stage: "confirmed",
      });
      eventDate = sourceType === "wedding"
        ? booking?.acceptedAlternateDate || booking?.answers?.weddingDate
        : booking?.acceptedAlternateDate || booking?.answers?.eventDate;
    }

    if (!booking) return res.status(404).json({ success: false, message: "Confirmed booking not found." });
    if (dateKey(eventDate) !== today) {
      return res.status(409).json({ success: false, message: "Messages can only be sent from this page for confirmed bookings scheduled today." });
    }

    try {
      await sendWhatsAppTextService(booking.customerPhone, cleanMessage);
    } catch (error) {
      const sendError = error.response?.data?.error?.message || error.message;
      logger.error(`Today booking follow-up WhatsApp send failed for ${booking._id}:`, sendError);
      return res.status(502).json({ success: false, message: `WhatsApp message could not be sent: ${sendError}` });
    }

    let warning = "";
    try {
      const chat = await Chat.create({
        restaurantId: booking.restaurantId,
        customerPhone: booking.customerPhone,
        customerName: booking.customerName || "WhatsApp Customer",
        botReply: cleanMessage,
        sender: "admin",
        direction: "admin_to_customer",
        source: "today_booking_follow_up",
        status: "sent",
        isBookingRelated: true,
        ...(sourceType === "booking" ? { bookingId: booking._id } : {}),
        metadata: sourceType === "booking"
          ? { bookingId: String(booking._id), bookingType: sourceType }
          : { [`${sourceType}BookingId`]: String(booking._id), bookingType: sourceType },
      });
      req.app.get("io")?.to("chat-admins").emit("whatsapp-new-message", {
        phone: booking.customerPhone.replace(/\D/g, ""),
        customerName: booking.customerName,
        botReply: cleanMessage,
        sender: "admin",
        isBot: false,
        timestamp: chat.createdAt,
        chatId: chat._id,
      });
    } catch (error) {
      warning = `Message was sent, but it could not be saved to Chat History: ${error.message}`;
      logger.error(`Today booking follow-up history save failed for ${booking._id}:`, error.message);
    }

    return res.json({ success: true, message: "WhatsApp message sent.", ...(warning ? { warning } : {}) });
  } catch (error) {
    logger.error("sendTodayBookingFollowUp error:", error);
    return sendCaughtError(req, res, error);
  }
};

const findLatestForPhone = async (restaurantId, phone, extra = {}) => {
  const candidates = await Booking.find({ restaurantId, ...extra }).sort({ createdAt: -1 }).limit(150);
  return candidates.find((candidate) => matchPhone(candidate.customerPhone, phone)) || null;
};

exports.confirmPaymentProof = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    const phone = digitsOnly(req.body.customerPhone || req.body.fromNumber);
    const language = detectLanguage(req.body.message, req.body.customerLanguage || "en");
    if (phone.length < 7) return res.status(400).json({ success: false, message: "A valid customerPhone is required" });
    const [standard, events] = await Promise.all([
      Booking.find({ restaurantId, status: { $in: ["pending", "pending_payment_verification"] }, paymentStatus: { $in: ["proof_received", "verifying"] }, paymentProofConfirmedByCustomer: { $ne: true } }).sort({ createdAt: -1 }).limit(100),
      WeddingBooking.find({ restaurantId, bookingType: { $in: ["wedding", "corporate"] }, paymentVerified: false, paymentStatus: "proof_received", stage: "cs_verification", paymentProofConfirmedByCustomer: { $ne: true } }).sort({ createdAt: -1 }).limit(100),
    ]);
    const matches = [
      ...standard.filter((item) => matchPhone(item.customerPhone, phone)).map((item) => ({ booking: item, type: "standard" })),
      ...events.filter((item) => matchPhone(item.customerPhone, phone)).map((item) => ({ booking: item, type: item.bookingType })),
    ].sort((a, b) => b.booking.createdAt - a.booking.createdAt);
    const match = matches[0];
    if (!match) return res.json({ success: true, data: { active: false, replyText: "" } });
    const booking = match.booking;
    const text = String(req.body.message || "").trim();
    // The yes and no words live in the CRM word lists, so staff can add how their customers answer.
    const lists = await loadKeywordLists(restaurantId);
    const short = text.replace(/[.!،۔\s]+$/u, "");
    const affirmative = matchedWords(short, wordsOf(lists, "affirm")).some((word) => word === short.toLowerCase());
    const negative = matchedWords(short, wordsOf(lists, "decline")).some((word) => word === short.toLowerCase());
    if (!affirmative && !negative) return res.json({ success: true, data: { active: false, replyText: "" } });
    if (negative) {
      booking.paymentProofConfirmedByCustomer = false;
      booking.customerLanguage = language;
      await booking.save();
      const replyText = (await renderMessage("payment_proof_send_correct", language, {}, { restaurantId })).text;
      return res.json({ success: true, data: { active: true, replyText, bookingType: match.type } });
    }
    if (match.type === "standard") {
      booking.status = "pending_payment_verification";
      booking.paymentStatus = "verifying";
    }
    booking.paymentProofConfirmedByCustomer = true;
    booking.customerLanguage = language;
    await booking.save();
    if (match.type === "standard") emitBooking(req, "booking_updated", booking);
    else if (match.type === "wedding") req.app.get("io")?.to("chat-admins").emit("wedding_booking_updated", { bookingId: booking._id, restaurantId, booking });
    else req.app.get("io")?.to("chat-admins").emit("corporate_booking_updated", { bookingId: booking._id, restaurantId, booking });
    let warning = "";
    let notificationSkipped = false;
    try {
      const notifyResult = await notifyCsTeam({
        caption: match.type === "standard" ? csPaymentCaption(booking) : eventPaymentCaption(booking, match.type),
        mediaUrl: match.type === "standard" ? booking.paymentScreenshotUrl : booking.paymentProofUrl,
        mediaType: "image",
        restaurantId,
        scheduleType: "payment_alert",
      });
      notificationSkipped = notifyResult === null;
      warning = notifyResult || "";
    } catch (error) {
      warning = `Proof was saved, but the CS WhatsApp notification failed: ${error.response?.data?.error?.message || error.message}`;
      logger.error(warning);
    }
    const customerReply = warning
      ? await customerCsNotifyFailureText(language, restaurantId)
      : notificationSkipped ? await proofSavedForSupportHoursText(language, restaurantId) : await customerWaitText(language, restaurantId);
    res.json({ success: true, data: { active: true, booking, replyText: customerReply, bookingType: match.type }, ...(warning ? { warning } : {}) });
  } catch (error) {
    logger.error("confirmPaymentProof error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.declineAdvancePayment = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    const phone = digitsOnly(req.body.customerPhone || req.body.fromNumber);
    const policy = await getBookingPaymentPolicy(restaurantId);
    const language = detectLanguage(req.body.message, req.body.customerLanguage || "en");
    if (phone.length < 7) return res.status(400).json({ success: false, message: "A valid customerPhone is required" });
    const pendingBooking = await findLatestForPhone(restaurantId, phone, {
      status: "pending",
      paymentStatus: { $in: ["unpaid", "payment_declined"] },
    });
    const advancePercent = Number(pendingBooking?.advancePercent ?? policy.advancePercent);
    const reason = String(req.body.reason || req.body.message || `Customer did not agree to pay the ${advancePercent}% advance.`).trim().slice(0, 500);
    if (advancePercent === 0) {
      const replyText = (await renderMessage("no_advance_staff_confirms", language, {}, { restaurantId })).text;
      return res.json({ success: true, data: { active: false, replyText } });
    }
    const message = String(req.body.message || "").trim();
    // "cannot pay" words and plain "no" words both come from the CRM word lists (step P4.3).
    const declineLists = await loadKeywordLists(restaurantId);
    const explicitPaymentDecline = matchedWords(message, wordsOf(declineLists, "cannot_pay_now")).length > 0
      || /\b(?:can't|cannot|cant|won't|will not|unable to|not able to)\s+(?:pay|make payment|send (?:the )?payment|afford)\b/i.test(message);
    const generalRefusal = matchedWords(message, wordsOf(declineLists, "decline")).length > 0
      || matchedWords(message, wordsOf(declineLists, "human_request")).length > 0
      || /\b(not now|later|not interested|don't want|do not want|too expensive|problem|issue)\b/i.test(message);
    const phoneTail = phone.slice(-7);
    const phonePattern = new RegExp(phoneTail.split("").join("[^0-9]*") + "$");
    const lastBotMessage = await Chat.findOne({
      restaurantId,
      customerPhone: { $regex: phonePattern },
      botReply: { $ne: "" },
    }).sort({ createdAt: -1 }).select("botReply createdAt").lean();
    const recentPaymentRequest = lastBotMessage
      && Date.now() - new Date(lastBotMessage.createdAt).getTime() <= 7 * 24 * 60 * 60 * 1000
      && matchedWords(lastBotMessage.botReply, wordsOf(declineLists, "payment_words")).length > 0;
    // "No, I have not paid yet" answers the bot's question about the payment; it does not refuse the advance.
    const notPaidYet = matchedWords(message, wordsOf(declineLists, "not_paid_yet")).length > 0;
    const declined = explicitPaymentDecline || (generalRefusal && recentPaymentRequest && !notPaidYet);
    if (!declined) return res.json({ success: true, data: { active: false, replyText: "" } });
    const booking = pendingBooking;
    if (!booking) return res.json({ success: true, data: { active: false, replyText: "" } });
    booking.paymentStatus = "payment_declined";
    booking.paymentDeclineReason = reason;
    booking.customerLanguage = language;
    await booking.save();
    emitBooking(req, "booking_updated", booking);
    let warning = "";
    let notificationSkipped = false;
    try {
      const notifyResult = await notifyCsTeam({ caption: csDeclineCaption(booking, reason), restaurantId, scheduleType: "payment_alert" });
      notificationSkipped = notifyResult === null;
      warning = notifyResult || "";
    } catch (error) {
      warning = `Saved in CRM, but the CS WhatsApp notification failed: ${error.response?.data?.error?.message || error.message}`;
      logger.error(warning);
    }
    const customerReply = warning
      ? await customerCsNotifyFailureText(language, restaurantId)
      : notificationSkipped ? await updateSavedForSupportHoursText(language, restaurantId)
        : (await renderMessage("details_saved_team_will_contact", language, {}, { restaurantId })).text;
    res.json({ success: true, data: { active: true, booking, replyText: customerReply }, ...(warning ? { warning } : {}) });
  } catch (error) {
    logger.error("declineAdvancePayment error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.getCustomerBookingContext = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    const phone = digitsOnly(req.query.phone || req.query.customerPhone);
    if (phone.length < 7) return res.status(400).json({ success: false, message: "A valid phone is required" });
    const phoneTail = phone.slice(-7);
    const phonePattern = new RegExp(phoneTail.split("").join("[^0-9]*") + "$");
    const [standard, events, bookingPaymentPolicy, chatHistory] = await Promise.all([
      Booking.find({ restaurantId, customerPhone: { $regex: phonePattern } }).sort({ createdAt: -1 }).limit(100).lean(),
      WeddingBooking.find({ restaurantId, customerPhone: { $regex: phonePattern } }).sort({ createdAt: -1 }).limit(100).lean(),
      getBookingPaymentPolicy(restaurantId),
      Chat.find({ restaurantId, customerPhone: { $regex: phonePattern }, createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } })
        .sort({ createdAt: -1 }).limit(20).select("customerPhone customerMessage botReply messageType createdAt").lean(),
    ]);
    const recentChat = chatHistory.filter((item) => matchPhone(item.customerPhone, phone)).map((item) => ({
      customerMessage: String(item.customerMessage || "").slice(0, 500),
      botReply: String(item.botReply || "").slice(0, 700),
      messageType: item.messageType || "text",
      hasMedia: ["image", "video", "audio", "document"].includes(item.messageType),
      createdAt: item.createdAt,
    }));
    const bookings = standard.filter((item) => matchPhone(item.customerPhone, phone)).slice(0, 8).map((item) => ({
      type: "standard",
      id: String(item._id),
      customerName: item.customerName,
      customerPhone: item.customerPhone,
      handledBy: item.handledBy || "whatsapp-bot",
      bookingSource: item.bookingSource,
      status: item.status,
      paymentStatus: item.paymentStatus,
      paymentVerified: ["advance_received", "paid"].includes(item.paymentStatus),
      category: item.bookingCategory || item.package,
      package: item.package,
      selectedItems: item.selectedItems || [],
      bookingDetails: item.bookingDetails || [],
      childPolicySnapshot: item.childPolicySnapshot || null,
      date: item.bookingDate,
      time: item.bookingTime,
      guests: item.numberOfPersons,
      totalAmount: item.totalAmount,
      advanceAmount: item.advanceAmount,
      advancePercent: item.advancePercent,
      paymentDeadlineAt: item.paymentDeadlineAt || null,
      paymentProofOnFile: Boolean(item.paymentScreenshotUrl),
      csRemarks: item.csRemarks || "",
      paymentDeclineReason: item.paymentDeclineReason || "",
      createdAt: item.createdAt,
    }));
    const eventBookings = events.filter((item) => matchPhone(item.customerPhone, phone)).slice(0, 8).map((item) => ({
      type: item.bookingType || "wedding",
      id: String(item._id),
      customerName: item.customerName,
      customerPhone: item.customerPhone,
      stage: item.stage,
      paymentStatus: item.paymentStatus,
      paymentVerified: Boolean(item.paymentVerified),
      status: item.stage,
      category: serviceForTemplateSync(item.bookingType === "corporate" ? "corporate" : "wedding")?.name || item.bookingType || "wedding",
      package: item.selectedMenuName || item.packageName || "",
      details: item.answers || {},
      hallName: item.hallName || "",
      date: item.acceptedAlternateDate || item.answers?.weddingDate || item.answers?.eventDate || "",
      guests: item.quotation?.guests || item.answers?.guests || null,
      totalAmount: item.quotation?.total || 0,
      advanceAmount: item.quotation?.advanceRequired || 0,
      advancePercent: item.quotation?.advancePercent ?? item.advancePercent,
      paymentDeadlineAt: item.paymentDeadlineAt || null,
      paymentProofOnFile: Boolean(item.paymentProofUrl),
      agreementRequired: true,
      agreementSaved: Boolean(item.agreementUrl),
      createdAt: item.createdAt,
    }));
    const latest = [...bookings, ...eventBookings].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
    const hasPaymentDecline = bookings.some((item) => item.paymentStatus === "payment_declined" || item.paymentDeclineReason);
    const currentPaymentInstructions = await paymentInstructions(null, { restaurantId, advancePercent: bookingPaymentPolicy.advancePercent });
    res.json({
      success: true,
      data: {
        phone,
        bookings,
        eventBookings,
        recentChat,
        bookingPaymentPolicy,
        hasPaymentDecline,
        // Configured company payment details, so the bot can repeat them exactly when asked.
        paymentInstructions: currentPaymentInstructions.configured ? currentPaymentInstructions : null,
        instruction: latest
          ? `This customer already has CRM records. Never say they have not booked, not paid, or must provide booking details again if a matching record shows otherwise. Latest: ${latest.category} · status ${latest.status} · payment ${latest.paymentStatus} · handled by ${latest.handledBy || "CRM team"}.`
          : "No saved CRM booking for this phone yet.",
      },
    });
  } catch (error) {
    logger.error("getCustomerBookingContext error:", error);
    sendCaughtError(req, res, error);
  }
};

// Shared with the agent-request controller (hand-off alerts to the CS team).
exports.notifyCsTeam = notifyCsTeam;
exports.bookingDetailLines = bookingDetailLines;
exports.moneyPk = moneyPk;
