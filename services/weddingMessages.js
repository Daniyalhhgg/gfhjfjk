// Every sentence the wedding enquiry flow sends to a customer (HANDOVER 5.B.2, step P4.2). The words live in the
// message templates "wedding_*" (seeds/data/message-templates.json), so staff edit them on Bot Messages & Words.
// This file only decides which template to use and fills in the values.
const { renderMessage } = require("./messageTemplates");
const { getHotel, getTimezone } = require("./hotelConfig");
const { fallbackAdvancePercent } = require("./bookingPaymentPolicy");

// The wedding flow always answered in English when the language was not Roman Urdu or Urdu; that stays so.
const languageOf = (language) => (language === "roman" || language === "ur" ? language : "en");

const say = async (key, language, vars = {}, restaurantId) =>
  (await renderMessage(key, languageOf(language), vars, restaurantId ? { restaurantId } : {})).text;

// Lists use the comma, semicolon and "and" of the customer's language (also templates).
const comma = async (language, restaurantId) => `${await say("list_separator_comma", language, {}, restaurantId)} `;
const semicolon = async (language, restaurantId) => `${await say("list_separator_semicolon", language, {}, restaurantId)} `;
const andWord = async (language, restaurantId) => ` ${await say("list_word_and", language, {}, restaurantId)} `;

const currencyOf = async (restaurantId) => {
  const hotel = await getHotel(restaurantId);
  return hotel.currencySymbol || hotel.currency;
};
const money = (value) => Number(value).toLocaleString("en-PK");

const question = (questionKey, language, restaurantId) => say(`wedding_question_${questionKey}`, language, {}, restaurantId);
const handoff = (language, restaurantId) => say("wedding_handoff", language, {}, restaurantId);
const guestsInvalid = (language, restaurantId) => say("wedding_guests_invalid", language, {}, restaurantId);
const dateInvalid = (language, restaurantId) => say("wedding_date_invalid", language, {}, restaurantId);
const acceptedNoAdvance = (language, restaurantId) => say("wedding_quote_accepted_no_advance", language, {}, restaurantId);
const sendProof = (language, restaurantId) => say("wedding_payment_send_proof", language, {}, restaurantId);
const defaultEventType = (language, restaurantId) => say("wedding_default_event_type", language, {}, restaurantId);

// The customer picked a date that was not offered: list the dates that were.
async function chooseDateHallMenu(dates, language, restaurantId) {
  return say("wedding_choose_date_hall_menu", language, { OPTIONS: dates.join(await comma(language, restaurantId)) }, restaurantId);
}

// No hall on the chosen date: offer the alternate dates found, each with its halls.
async function noHallOnDate(suggestions, language, restaurantId) {
  const options = suggestions.map((item) => `${item.date} (${item.halls.map((venue) => venue.hallName).join(", ")})`).join("; ");
  return say("wedding_no_hall_on_date", language, { OPTIONS: options }, restaurantId);
}

// Hall and/or menu still to choose before the quotation. Pass the halls to choose from, the menus, or both.
async function chooseMissing({ halls = null, packages = null }, language, restaurantId) {
  const currency = await currencyOf(restaurantId);
  const missing = [];
  if (halls) missing.push(await say("wedding_missing_hall", language, { HALLS: halls.map((item) => item.hallName).join(", ") }, restaurantId));
  if (packages) {
    const menus = [];
    for (const item of packages) {
      menus.push(await say("wedding_menu_price_option", language, { NAME: item.name, CURRENCY: currency, PRICE: money(item.pricePerPerson) }, restaurantId));
    }
    missing.push(await say("wedding_missing_menu", language, { MENUS: menus.join(", ") }, restaurantId));
  }
  return say("wedding_choose_missing", language, { MISSING: missing.join(await andWord(language, restaurantId)) }, restaurantId);
}

// Sent after the ten questions: free halls (or alternate dates), the menus, the offer and what to do next.
async function detailsSaved({ date, available, alternatives, packages, offerPrice, perks }, language, restaurantId) {
  const currency = await currencyOf(restaurantId);
  const listComma = await comma(language, restaurantId);
  let availability;
  if (available.length) {
    const halls = [];
    for (const hall of available) halls.push(await say("wedding_hall_capacity", language, { HALL: hall.hallName, CAPACITY: hall.capacity }, restaurantId));
    availability = await say("wedding_halls_available", language, { DATE: date, HALLS: halls.join(listComma) }, restaurantId);
  } else {
    const dates = alternatives.map((item) => `${item.date} (${item.halls.map((hall) => hall.hallName).join(listComma)})`).join(await semicolon(language, restaurantId));
    const alternativesPart = alternatives.length ? await say("wedding_alternate_dates", language, { DATES: dates }, restaurantId) : "";
    availability = await say("wedding_halls_none", language, { DATE: date, ALTERNATIVES: alternativesPart }, restaurantId);
  }
  const menuOptions = [];
  for (const item of packages) menuOptions.push(await say("wedding_menu_option", language, { NAME: item.name, CURRENCY: currency, PRICE: item.pricePerPerson }, restaurantId));
  const menus = await say("wedding_menus", language, { MENUS: menuOptions.join("; ") }, restaurantId);
  const perkNames = [];
  if (perks.hallWaiver) perkNames.push(await say("wedding_perk_hall_waiver", language, {}, restaurantId));
  if (perks.freeRoom) perkNames.push(await say("wedding_perk_free_room", language, {}, restaurantId));
  const perksPart = perkNames.length ? await say("wedding_offer_perks", language, { PERKS: perkNames.join(listComma) }, restaurantId) : "";
  const offer = await say("wedding_offer", language, { CURRENCY: currency, PRICE: offerPrice, PERKS: perksPart }, restaurantId);
  const nextStep = available.length
    ? await say("wedding_next_choose_hall_menu", language, {}, restaurantId)
    : alternatives.length ? await say("wedding_next_choose_alternate", language, {}, restaurantId) : await handoff(language, restaurantId);
  return say("wedding_details_saved", language, { AVAILABILITY: availability, MENUS: menus, OFFER: offer, NEXT_STEP: nextStep }, restaurantId);
}

// The customer accepted the quotation and an advance is due: amount, deadline and the hotel's payment account.
async function paymentRequest(booking, payment, language) {
  const restaurantId = booking.restaurantId;
  const amount = `${await currencyOf(restaurantId)} ${money(booking.quotation.advanceRequired)}`;
  const percent = Number(booking.quotation.advancePercent ?? booking.advancePercent ?? fallbackAdvancePercent());
  const deadline = booking.paymentDeadlineAt
    ? new Date(booking.paymentDeadlineAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: getTimezone() })
    : "";
  const details = [
    `Bank: ${payment.bankName}`,
    `Account title: ${payment.accountTitle}`,
    payment.accountNumber ? `Account number: ${payment.accountNumber}` : "",
    payment.iban ? `IBAN: ${payment.iban}` : "",
  ].filter(Boolean);
  const deadlinePart = deadline ? ` ${await say("wedding_payment_deadline", language, { DEADLINE: deadline }, restaurantId)}` : "";
  return say("wedding_quote_accepted_payment", language, { PERCENT: percent, AMOUNT: amount, DEADLINE: deadlinePart, PAYMENT_DETAILS: details.join("\n") }, restaurantId);
}

// WhatsApp message sent when staff confirm the wedding booking.
async function confirmation(booking) {
  const restaurantId = booking.restaurantId;
  const language = booking.customerLanguage;
  const currency = await currencyOf(restaurantId);
  const asAgreed = await say("wedding_default_as_agreed", language, {}, restaurantId);
  const advancePaid = Number(booking.quotation.advancePercent ?? fallbackAdvancePercent()) > 0;
  const advanceLine = advancePaid
    ? await say("wedding_confirmed_advance_paid", language, { CURRENCY: currency, AMOUNT: money(booking.quotation.advanceRequired || 0) }, restaurantId)
    : await say("wedding_confirmed_no_advance", language, { CURRENCY: currency }, restaurantId);
  return say("wedding_booking_confirmed", language, {
    CUSTOMER_NAME: booking.customerName || await say("wedding_default_customer_name", language, {}, restaurantId),
    EVENT_TYPE: booking.answers.eventType || await defaultEventType(language, restaurantId),
    HALL: booking.hallName,
    DATE: booking.acceptedAlternateDate || booking.answers.weddingDate,
    TIME: [booking.answers.startTime, booking.answers.endTime].filter(Boolean).join(" - ") || asAgreed,
    GUESTS: booking.quotation.guests || booking.answers.guests || asAgreed,
    MENU: booking.selectedMenuName || booking.packageName || asAgreed,
    ADVANCE_LINE: advanceLine,
  }, restaurantId);
}

module.exports = {
  question, handoff, guestsInvalid, dateInvalid, acceptedNoAdvance, sendProof, defaultEventType,
  chooseDateHallMenu, noHallOnDate, chooseMissing, detailsSaved, paymentRequest, confirmation, languageOf,
};
