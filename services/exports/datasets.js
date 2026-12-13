// What each list page can export (step P8.8). Every dataset reads the same records its page shows, on the server, so
// the file holds everything the filters match, not only what the browser had loaded.
// Column types decide how a value is written: text, phone, number, money, day (a calendar day such as a booking date)
// and datetime (a moment, shown in the hotel timezone).
const Booking = require("../../models/Booking");
const WeddingBooking = require("../../models/WeddingBooking");
const Chat = require("../../models/Chat");
const Reminder = require("../../models/Reminder");
const Setting = require("../../models/Setting");

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const clean = (value, max = 80) => String(value === undefined || value === null ? "" : value).trim().slice(0, max);
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dayRange = (filters, field) => {
  const range = {};
  if (DAY.test(clean(filters.from))) range.$gte = new Date(`${filters.from}T00:00:00.000Z`);
  if (DAY.test(clean(filters.to))) range.$lte = new Date(`${filters.to}T23:59:59.999Z`);
  return Object.keys(range).length ? { [field]: range } : {};
};
const searchOn = (filters, fields) => {
  const text = clean(filters.search);
  if (!text) return {};
  const pattern = new RegExp(escapeRegex(text), "i");
  const digits = text.replace(/\D/g, "");
  return { $or: fields.map((field) => ({ [field]: /phone|number/i.test(field) && digits.length >= 3 ? new RegExp(escapeRegex(digits)) : pattern })) };
};
const oneOf = (value, allowed) => (allowed.includes(value) ? value : "");

const DATASETS = {
  bookings: {
    label: "Bookings",
    permission: "exports.bookings",
    filters: ["from", "to", "status", "category", "search"],
    columns: [
      { key: "customerName", label: "Customer", type: "text" },
      { key: "customerPhone", label: "Phone", type: "phone" },
      { key: "customerEmail", label: "Email", type: "text" },
      { key: "category", label: "Service", type: "text" },
      { key: "package", label: "Package", type: "text" },
      { key: "items", label: "Selected items", type: "text" },
      { key: "bookingDate", label: "Date", type: "day" },
      { key: "checkOutDate", label: "Check-out", type: "day" },
      { key: "bookingTime", label: "Time", type: "text" },
      { key: "numberOfPersons", label: "Guests", type: "number" },
      { key: "roomType", label: "Room type", type: "text" },
      { key: "numberOfRooms", label: "Rooms", type: "number" },
      { key: "status", label: "Status", type: "status" },
      { key: "paymentStatus", label: "Payment", type: "status" },
      { key: "totalAmount", label: "Total", type: "money" },
      { key: "advanceAmount", label: "Advance", type: "money" },
      { key: "bookingSource", label: "Source", type: "text" },
      { key: "specialRequests", label: "Requests", type: "text" },
      { key: "createdAt", label: "Booked on", type: "datetime" },
    ],
    query: async (restaurantId, filters) => {
      const status = clean(filters.status);
      const category = clean(filters.category, 120);
      const rows = await Booking.find({
        restaurantId,
        ...dayRange(filters, "bookingDate"),
        ...(status ? { status } : {}),
        ...(category ? { $or: [{ bookingCategory: category }, { package: category }] } : {}),
        ...searchOn(filters, ["customerName", "customerPhone"]),
      }).sort({ bookingDate: -1, createdAt: -1 }).lean();
      return rows.map((b) => ({
        ...b,
        category: b.bookingCategory || b.package || "",
        items: (b.selectedItems || []).map((item) => `${item.name} x${item.quantity || 1}`).join("; "),
      }));
    },
  },

  event_bookings: {
    label: "Event bookings",
    permission: "exports.bookings",
    filters: ["from", "to", "type", "stage", "search"],
    columns: [
      { key: "bookingType", label: "Type", type: "text" },
      { key: "customerName", label: "Customer", type: "text" },
      { key: "customerPhone", label: "Phone", type: "phone" },
      { key: "stage", label: "Stage", type: "status" },
      { key: "eventDate", label: "Event date", type: "day" },
      { key: "hallName", label: "Hall", type: "text" },
      { key: "guests", label: "Guests", type: "number" },
      { key: "menu", label: "Menu", type: "text" },
      { key: "total", label: "Quotation total", type: "money" },
      { key: "advance", label: "Advance", type: "money" },
      { key: "paymentStatus", label: "Payment", type: "status" },
      { key: "createdAt", label: "Enquiry on", type: "datetime" },
    ],
    query: async (restaurantId, filters) => {
      const type = oneOf(clean(filters.type), ["wedding", "corporate"]);
      const stage = clean(filters.stage);
      const rows = await WeddingBooking.find({
        restaurantId,
        ...(type ? { bookingType: type } : {}),
        ...(stage ? { stage } : {}),
        ...dayRange(filters, "createdAt"),
        ...searchOn(filters, ["customerName", "customerPhone"]),
      }).sort({ createdAt: -1 }).lean();
      return rows.map((e) => ({
        ...e,
        eventDate: e.acceptedAlternateDate || e.answers?.weddingDate || e.answers?.eventDate || "",
        guests: e.quotation?.guests || e.answers?.guests || null,
        menu: e.selectedMenuName || e.packageName || "",
        total: e.quotation?.total || 0,
        advance: e.quotation?.advanceRequired || 0,
      }));
    },
  },

  customers: {
    label: "Customers",
    permission: "exports.customers",
    filters: ["search"],
    columns: [
      { key: "customerName", label: "Customer", type: "text" },
      { key: "customerPhone", label: "Phone", type: "phone" },
      { key: "messages", label: "Messages", type: "number" },
      { key: "bookings", label: "Bookings", type: "number" },
      { key: "lastMessage", label: "Last message", type: "text" },
      { key: "lastContact", label: "Last contact", type: "datetime" },
    ],
    query: async (restaurantId, filters) => {
      const [chats, bookings] = await Promise.all([
        Chat.aggregate([
          { $match: { restaurantId, ...searchOn(filters, ["customerName", "customerPhone"]) } },
          { $sort: { createdAt: 1 } },
          { $group: { _id: "$customerPhone", customerName: { $last: "$customerName" }, lastMessage: { $last: "$customerMessage" }, lastContact: { $max: "$createdAt" }, messages: { $sum: 1 } } },
          { $sort: { lastContact: -1 } },
        ]),
        Booking.aggregate([{ $match: { restaurantId } }, { $group: { _id: "$customerPhone", count: { $sum: 1 } } }]),
      ]);
      const key = (phone) => String(phone || "").replace(/\D/g, "").slice(-10);
      const counts = new Map();
      bookings.forEach((row) => counts.set(key(row._id), (counts.get(key(row._id)) || 0) + row.count));
      return chats.map((row) => ({ ...row, customerPhone: row._id, bookings: counts.get(key(row._id)) || 0 }));
    },
  },

  reminders: {
    label: "Reminders",
    permission: "exports.reminders",
    filters: ["from", "to", "status", "reason", "search"],
    columns: [
      { key: "fromNumber", label: "Number", type: "phone" },
      { key: "customerName", label: "Customer", type: "text" },
      { key: "reason", label: "Reason", type: "text" },
      { key: "status", label: "Status", type: "status" },
      { key: "reminderDate", label: "Date", type: "day" },
      { key: "reminderTime", label: "Time", type: "text" },
      { key: "customerMessage", label: "Note", type: "text" },
      { key: "createdAt", label: "Created", type: "datetime" },
    ],
    query: async (restaurantId, filters) => {
      const status = clean(filters.status);
      const reason = clean(filters.reason);
      const range = {};
      if (DAY.test(clean(filters.from))) range.$gte = filters.from;
      if (DAY.test(clean(filters.to))) range.$lte = filters.to;
      return Reminder.find({
        restaurantId,
        ...(status ? { status } : {}),
        ...(reason ? { reason } : {}),
        ...(Object.keys(range).length ? { reminderDate: range } : {}),
        ...searchOn(filters, ["customerName", "fromNumber"]),
      }).sort({ reminderDate: -1, createdAt: -1 }).lean();
    },
  },

  revenue: {
    label: "Revenue history",
    permission: "exports.revenue",
    filters: ["from", "to"],
    columns: [
      { key: "date", label: "Date", type: "day" },
      { key: "amount", label: "Revenue", type: "money" },
      { key: "note", label: "Note", type: "text" },
      { key: "updatedBy", label: "Entered by", type: "text" },
      { key: "updatedAt", label: "Last updated", type: "datetime" },
    ],
    query: async (restaurantId, filters) => {
      const setting = await Setting.findOne({ restaurantId }).select("dailyRevenueEntries").lean();
      const from = DAY.test(clean(filters.from)) ? filters.from : "";
      const to = DAY.test(clean(filters.to)) ? filters.to : "";
      return [...(setting?.dailyRevenueEntries || [])]
        .filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    },
  },
};

const getDataset = (key) => (Object.prototype.hasOwnProperty.call(DATASETS, key) ? DATASETS[key] : null);

// The columns asked for, in the dataset's order; unknown keys are ignored and none asked means all.
const pickColumns = (dataset, wanted) => {
  const keys = Array.isArray(wanted) ? wanted.map(String) : [];
  const chosen = dataset.columns.filter((column) => keys.includes(column.key));
  return chosen.length ? chosen : dataset.columns;
};

// Only the filters a dataset knows are kept, as short text.
const pickFilters = (dataset, filters = {}) => Object.fromEntries(dataset.filters
  .map((key) => [key, clean(filters[key], 120)])
  .filter(([, value]) => value));

module.exports = { DATASETS, getDataset, pickColumns, pickFilters };
