// One-booking documents as print pages for PDF (step P8.8): booking confirmation, wedding and corporate quotation,
// and payment receipt. The staff member's browser prints or saves the page as PDF, so Urdu names are shaped correctly
// with a Nastaliq font. Which sections appear follows the booking's state: a quotation while it is not confirmed, a
// confirmation once it is, and a receipt section when the advance is verified.
const AppError = require("../../errors/AppError");
const Booking = require("../../models/Booking");
const WeddingBooking = require("../../models/WeddingBooking");
const { can } = require("../../config/permissions");
const { getHotel, getTimezone } = require("../hotelConfig");
const { recordActivity } = require("../activityLog");
const { wallClock } = require("./writers");

const escapeHtml = (text) => String(text === null || text === undefined ? "" : text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const pad = (number) => String(number).padStart(2, "0");
const dayOf = (value) => {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
};
const momentOf = (value, timeZone) => {
  if (!value) return "";
  const date = wallClock(new Date(value), timeZone);
  return `${date.toISOString().slice(0, 10)} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
};
const maskPhone = (phone) => { const digits = String(phone || "").replace(/\D/g, ""); return digits.length > 4 ? `${"*".repeat(digits.length - 4)}${digits.slice(-4)}` : digits; };

const PAID_STANDARD = ["advance_received", "paid"];
const CONFIRMED_STANDARD = ["confirmed", "checked_in", "completed"];
const CONFIRMED_EVENT = ["confirmed", "finalization", "reminder", "event_setup", "executed", "feedback"];

const page = ({ hotel, title, reference, sections, generated }) => Buffer.from(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(`${title} ${reference}`)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu&display=swap">
<style>
  body { font-family: Inter, Arial, "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Urdu Typesetting", sans-serif; margin: 32px; color: #111827; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0F4C3F; padding-bottom: 10px; margin-bottom: 18px; }
  .hotel { font-size: 20px; font-weight: 700; } .logo { max-height: 56px; } h1 { font-size: 18px; margin: 0 0 4px; } .ref { color: #475569; font-size: 12px; }
  h2 { font-size: 14px; margin: 18px 0 6px; color: #0F4C3F; } table { width: 100%; border-collapse: collapse; font-size: 12px; }
  td, th { border: 1px solid #CBD5E1; padding: 6px 8px; text-align: left; } th { background: #F1F5F9; width: 34%; }
  td.amount { text-align: right; white-space: nowrap; } tr.total td, tr.total th { font-weight: 700; background: #F8FAFC; }
  td { unicode-bidi: plaintext; } footer { margin-top: 24px; font-size: 11px; color: #64748B; } @page { size: A4; margin: 14mm; } @media print { .no-print { display: none; } }
</style></head>
<body onload="setTimeout(function () { window.print(); }, 400)">
<header><div><div class="hotel">${escapeHtml(hotel.name)}</div><h1>${escapeHtml(title)}</h1><div class="ref">Reference ${escapeHtml(reference)}</div></div>
${/^https:\/\//i.test(String(hotel.logoUrl || "")) ? `<img class="logo" src="${escapeHtml(hotel.logoUrl)}" alt="">` : ""}</header>
<p class="no-print ref">Use the print dialog to save this page as PDF.</p>
${sections.map((section) => `<h2>${escapeHtml(section.heading)}</h2><table>${section.rows.filter((row) => row[1] !== "" && row[1] !== null && row[1] !== undefined).map(([label, value, kind]) => `<tr${kind === "total" ? ' class="total"' : ""}><th>${escapeHtml(label)}</th><td${kind ? ' class="amount"' : ""}>${escapeHtml(value)}</td></tr>`).join("")}</table>`).join("")}
<footer>Generated ${escapeHtml(generated)}</footer>
</body></html>`, "utf8");

const money = (currency) => (value) => `${currency ? `${currency} ` : ""}${Number(value || 0).toLocaleString("en-PK")}`;

async function bookingDocument({ admin, kind, id, now = new Date() }) {
  if (!can(admin.role, "exports.bookings")) throw new AppError("AUTH_FORBIDDEN", { message: "You may not print booking documents." });
  if (!["booking", "event"].includes(kind)) throw new AppError("VALIDATION_FAILED", { message: "Unknown document." });
  const restaurantId = admin.restaurantId;
  const Model = kind === "booking" ? Booking : WeddingBooking;
  const record = await Model.findOne({ _id: id, restaurantId }).lean().catch(() => null);
  if (!record) throw new AppError("NOT_FOUND", { message: "Booking not found." });
  const hotel = await getHotel(restaurantId);
  const timeZone = getTimezone(restaurantId);
  const rs = money(hotel.currencySymbol || hotel.currency || "");
  const phone = can(admin.role, "exports.unmasked") ? record.customerPhone : maskPhone(record.customerPhone);
  const reference = String(record._id).slice(-8).toUpperCase();
  const sections = [{ heading: "Customer", rows: [["Name", record.customerName], ["Phone", phone], ["Email", record.customerEmail || ""]] }];
  let title;

  if (kind === "booking") {
    const confirmed = CONFIRMED_STANDARD.includes(record.status);
    const paid = PAID_STANDARD.includes(record.paymentStatus);
    title = confirmed ? "Booking confirmation" : paid ? "Payment receipt" : "Booking summary";
    sections.push({ heading: "Booking", rows: [
      ["Service", record.bookingCategory || record.package], ["Package", record.package], ["Date", dayOf(record.bookingDate)],
      ["Check-out", dayOf(record.checkOutDate)], ["Time", record.bookingTime], ["Guests", record.numberOfPersons],
      ["Room type", record.roomType], ["Status", record.status], ["Special requests", record.specialRequests],
      ...(record.selectedItems || []).map((item) => [item.name, `x${item.quantity || 1}`]),
    ] });
    sections.push({ heading: "Payment", rows: [
      ["Total", rs(record.totalAmount), "total"], [`Advance (${record.advancePercent ?? 0}%)`, rs(record.advanceAmount), "amount"],
      ["Payment status", record.paymentStatus], ["Verified on", momentOf(record.paymentVerifiedAt, timeZone)],
    ] });
    if (paid) sections.push({ heading: "Receipt", rows: [["Received", rs(record.advanceAmount), "total"], ["Received on", momentOf(record.paymentVerifiedAt || record.updatedAt, timeZone)]] });
  } else {
    const quotation = record.quotation || {};
    const confirmed = CONFIRMED_EVENT.includes(record.stage);
    const typeLabel = record.bookingType === "corporate" ? "Corporate" : "Wedding";
    title = confirmed ? `${typeLabel} booking confirmation` : record.paymentVerified ? `${typeLabel} payment receipt` : `${typeLabel} quotation`;
    sections.push({ heading: "Event", rows: [
      ["Event", record.answers?.eventType || typeLabel], ["Date", dayOf(record.acceptedAlternateDate || record.answers?.weddingDate || record.answers?.eventDate)],
      ["Hall", record.hallName], ["Guests", quotation.guests || record.answers?.guests], ["Menu", record.selectedMenuName || record.packageName], ["Stage", record.stage],
    ] });
    if (quotation.total) {
      sections.push({ heading: "Quotation", rows: [
        [`Menu (${quotation.guests || 0} x ${rs(quotation.menuPricePerPerson)})`, rs(quotation.menuSubtotal), "amount"],
        ["Hall rental", quotation.hallRental ? rs(quotation.hallRental) : "", "amount"],
        ...(quotation.addOns || []).map((item) => [`${item.label} x${item.quantity}`, rs(item.total), "amount"]),
        ["Decor", quotation.decorCost ? rs(quotation.decorCost) : "", "amount"],
        ["Discount", quotation.discount ? `- ${rs(quotation.discount)}` : "", "amount"],
        [`Tax (${quotation.taxPercent || 0}%)`, rs(quotation.taxAmount), "amount"],
        ["Total", rs(quotation.total), "total"],
        [`Advance (${quotation.advancePercent ?? 0}%)`, rs(quotation.advanceRequired), "amount"],
        ...(quotation.rulesApplied || []).map((rule) => ["Note", rule]),
      ] });
    }
    if (record.paymentVerified) sections.push({ heading: "Receipt", rows: [["Advance received", rs(quotation.advanceRequired), "total"], ["Verified on", momentOf(record.paymentVerifiedAt, timeZone)]] });
  }

  await recordActivity({ restaurantId, entityType: "export", entityId: String(record._id), customerPhone: String(record.customerPhone || "").replace(/\D/g, ""), action: "document_printed", after: { title, kind } });
  return {
    buffer: page({ hotel: { name: hotel.name || "", logoUrl: hotel.logoUrl || "" }, title, reference, sections, generated: `${momentOf(now, timeZone)} (${timeZone}) by ${admin.name || admin.email || "staff"}` }),
    fileName: `${title.replace(/\s+/g, "-")}_${reference}.html`,
    contentType: "text/html; charset=utf-8",
  };
}

module.exports = { bookingDocument };
