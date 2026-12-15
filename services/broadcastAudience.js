const Booking = require("../models/Booking");
const Chat = require("../models/Chat");
const Menu = require("../models/Menu");
const RoomType = require("../models/RoomType");
const WeddingBooking = require("../models/WeddingBooking");
const WeddingHall = require("../models/WeddingHall");
const AppError = require("../errors/AppError");
const { loadCategories } = require("./categoryService");
const { normalizeWhatsAppPhone } = require("../utils/phoneNumber");
const { isCustomerInbound } = require("../utils/inboundChat");
const VENUE_GROUPS = require("../seeds/data/broadcast-venue-groups.json");

// Who a broadcast can reach (steps P7.5 and P7.8): customers whose bookings or messages match a service of the hotel.
// A service is matched by its own name, aliases and keywords from the CRM, so a new service is an audience at once.
// Venue groups (halls and boardrooms) come from seeds/data/broadcast-venue-groups.json, not from code.

const aliasesOf = (service) => [...new Set([
  service.name,
  ...(service.aliases?.en || []), ...(service.aliases?.roman || []),
  ...(service.keywords?.en || []), ...(service.keywords?.roman || []),
].map((value) => String(value || "").trim()).filter(Boolean))];

const aliasesFor = (category, aliasesByName) => {
  if (aliasesByName[category]) return aliasesByName[category];
  const group = VENUE_GROUPS.find((entry) => entry.name === category);
  return group ? group.aliases : [category];
};

const normalizeText = (value) => String(value || "").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const hasPhrase = (text, phrase) => {
  const haystack = ` ${normalizeText(text)} `;
  const needle = ` ${normalizeText(phrase)} `;
  return needle.trim().length > 1 && haystack.includes(needle);
};

function extractMenuItems(menu, roomTypes) {
  const names = [
    ...(menu.dishes || []),
    ...(menu.weddingPackages || []).map((item) => item.name),
    ...(menu.weddingVenues || []).map((item) => item.name),
    ...(menu.corporatePackages || []).map((item) => item.title),
    ...(menu.corporateMeals || []).map((item) => item.meal),
    ...(menu.restaurantDeals || []).flatMap((item) => [item.title, ...(item.items || [])]),
    ...(menu.restaurantItemPricing || []).map((item) => item.name),
    ...(menu.auditoriumOfferVariants || []).map((item) => item.title),
    ...(menu.extraPrices || []).map((item) => item.label),
  ];
  if (menu.category === "Rooms") names.push(...roomTypes.map((room) => room.name));
  return [...new Set(names.map((name) => String(name || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

async function loadAudienceData(restaurantId) {
  const activeServices = (await loadCategories(restaurantId)).filter((item) => item.active !== false);
  const serviceFor = (template) => (activeServices.find((item) => item.template === template) || {}).name || "";
  const [menus, roomTypes, bookings, chats, eventBookings, venues] = await Promise.all([
    Menu.find({ restaurantId, isActive: true }).lean(),
    RoomType.find({ restaurantId, isActive: true }).select("name").lean(),
    Booking.find({ restaurantId }).select("customerPhone customerName package bookingCategory selectedItems").lean(),
    Chat.find({ restaurantId }).select("customerPhone customerName customerMessage botReply direction sender createdAt").lean(),
    WeddingBooking.find({ restaurantId }).select("customerPhone customerName bookingType packageName selectedMenuName hallName answers").lean(),
    WeddingHall.find({ restaurantId, isActive: true }).select("name venueType").lean(),
  ]);

  const customers = new Map();
  const getCustomer = (phone, name = "") => {
    const normalized = normalizeWhatsAppPhone(phone);
    if (!/^\d{10,15}$/.test(normalized)) return null;
    if (!customers.has(normalized)) customers.set(normalized, {
      phone: normalized,
      name: String(name || "").trim(),
      bookings: [],
      conversations: [],
      inboundMessages: [],
      latestInboundAt: null,
    });
    const customer = customers.get(normalized);
    if (!customer.name && name) customer.name = String(name).trim();
    return customer;
  };

  for (const booking of bookings) {
    const customer = getCustomer(booking.customerPhone, booking.customerName);
    if (customer) customer.bookings.push(booking);
  }
  for (const event of eventBookings) {
    const customer = getCustomer(event.customerPhone, event.customerName);
    if (!customer) continue;
    const corporate = event.bookingType === "corporate";
    customer.bookings.push({
      bookingCategory: serviceFor(corporate ? "corporate" : "wedding"),
      package: [event.packageName, event.selectedMenuName, event.hallName, ...Object.values(event.answers || {})].filter(Boolean).join(" "),
      selectedItems: [event.packageName, event.selectedMenuName, event.hallName].filter(Boolean).map((name) => ({ name })),
    });
  }
  for (const chat of chats) {
    const customer = getCustomer(chat.customerPhone, chat.customerName);
    if (!customer) continue;
    if (isCustomerInbound(chat) && chat.createdAt) {
      const message = String(chat.customerMessage || "").trim();
      customer.conversations.push(message);
      const timestamp = new Date(chat.createdAt);
      if (!Number.isNaN(timestamp.getTime())) {
        customer.inboundMessages.push({ message, createdAt: timestamp });
        if (!customer.latestInboundAt || timestamp > customer.latestInboundAt) customer.latestInboundAt = timestamp;
      }
    }
  }

  const serviceNames = activeServices.map((item) => item.name);
  const aliasesByName = Object.fromEntries(activeServices.map((item) => [item.name, aliasesOf(item)]));
  const menuByCategory = new Map(menus.map((menu) => [menu.category, menu]));
  const categories = [...new Set([...serviceNames, ...VENUE_GROUPS.map((group) => group.name)])].map((name) => {
    const menu = menuByCategory.get(name) || {};
    const categoryRoomTypes = name === "Rooms" ? roomTypes : [];
    const group = VENUE_GROUPS.find((entry) => entry.name === name);
    const venueItems = group ? venues.filter((venue) => venue.venueType === group.venueType).map((venue) => venue.name) : [];
    return { name, items: [...new Set([...extractMenuItems(menu, categoryRoomTypes), ...venueItems])].sort((a, b) => a.localeCompare(b)) };
  });
  return { customers: [...customers.values()], categories, aliasesByName };
}

function matchesAudience(customer, category, item, aliasesByName = {}) {
  const aliases = aliasesFor(category, aliasesByName);
  const categoryMatches = (text) => aliases.some((alias) => hasPhrase(text, alias));
  const bookings = customer.bookings.filter((booking) => {
    const bookingText = `${booking.bookingCategory || ""} ${booking.package || ""}`;
    return booking.bookingCategory === category || categoryMatches(bookingText);
  });
  const messages = customer.conversations.filter(categoryMatches);
  if (!bookings.length && !messages.length) return false;
  if (!item) return true;
  const matchingBookings = bookings.some((booking) => {
    const selected = (booking.selectedItems || []).map((entry) => entry.name || "").join(" ");
    return hasPhrase(`${selected} ${booking.package || ""}`, item);
  });
  const matchingMessages = messages.some((text) => hasPhrase(text, item));
  return matchingBookings || matchingMessages;
}

function getMenuLeadContact(customer, category, aliasesByName = {}) {
  const aliases = aliasesFor(category, aliasesByName);
  const categoryMatches = (text) => aliases.some((alias) => hasPhrase(text, alias));
  const messages = customer.inboundMessages.filter(({ message }) => categoryMatches(message));
  const bookings = customer.bookings.filter((booking) => {
    const bookingText = `${booking.bookingCategory || ""} ${booking.package || ""}`;
    return booking.bookingCategory === category || categoryMatches(bookingText);
  });
  const latestMessage = messages.reduce((latest, entry) =>
    !latest || entry.createdAt > latest.createdAt ? entry : latest, null);
  return {
    name: customer.name || "WhatsApp Customer",
    phone: customer.phone,
    questions: messages.length,
    lastAskedAt: latestMessage?.createdAt || null,
    lastMessage: latestMessage?.message || "",
    bookingInterest: bookings.length > 0,
  };
}

async function getSegment(restaurantId, category, item) {
  const { customers, categories, aliasesByName } = await loadAudienceData(restaurantId);
  if (!category) return { customers: [], categories };
  if (!categories.some((entry) => entry.name === category)) {
    throw new AppError("VALIDATION_FAILED", { message: "Choose a valid category." });
  }
  const selectedCategory = categories.find((entry) => entry.name === category);
  if (item && !selectedCategory.items.includes(item)) {
    throw new AppError("VALIDATION_FAILED", { message: "Choose an item that belongs to this category." });
  }
  return { customers: customers.filter((customer) => matchesAudience(customer, category, item, aliasesByName)), categories };
}

module.exports = { loadAudienceData, getSegment, matchesAudience, getMenuLeadContact, aliasesOf, VENUE_GROUPS };
