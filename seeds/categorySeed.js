// Starting services for a new hotel (step P3.1). The seed only creates services that are missing and never changes
// one that staff already edited. After the first run the Services page in the CRM is the only place that changes them.
const Category = require("../models/Category");
const Menu = require("../models/Menu");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

const THREE_HOUR_SLOTS = [
  { label: "3 PM - 5 PM", startTime: "15:00", endTime: "17:00" },
  { label: "5 PM - 7 PM", startTime: "17:00", endTime: "19:00" },
  { label: "7 PM - 9 PM", startTime: "19:00", endTime: "21:00" },
];

const DEFAULT_CATEGORIES = [
  {
    name: "Hi-Tea Buffet", kind: "slot", icon: "☕", color: "#c2410c", sortOrder: 1,
    timeSlots: THREE_HOUR_SLOTS,
    aliases: { en: ["hi tea", "hi-tea", "hitea", "high tea"], roman: [], ur: [] },
  },
  {
    name: "Dinner Buffet", kind: "slot", icon: "🍽️", color: "#7c2d12", sortOrder: 2,
    timeSlots: [
      { label: "7 PM - 8:30 PM", startTime: "19:00", endTime: "20:30" },
      { label: "9 PM - 10:30 PM", startTime: "21:00", endTime: "22:30" },
    ],
    aliases: { en: ["dinner", "dinner buffet", "buffet"], roman: [], ur: [] },
  },
  {
    name: "Wedding Package", slotKey: "Wedding", kind: "event", icon: "💍", color: "#9d174d", sortOrder: 3,
    timeSlots: [
      { label: "1 PM - 4 PM", startTime: "13:00", endTime: "16:00" },
      { label: "7 PM - 10 PM", startTime: "19:00", endTime: "22:00" },
    ],
    aliases: { en: ["wedding", "wedding package", "wedding hall"], roman: [], ur: [] },
  },
  {
    name: "Corporate", kind: "event", icon: "💼", color: "#1d4ed8", sortOrder: 4,
    timeSlots: [],
    aliases: { en: ["corporate", "board room", "boardroom", "meeting"], roman: [], ur: [] },
  },
  {
    name: "Pool/Gym", kind: "walkin", icon: "🏊", color: "#0e7490", sortOrder: 5,
    timeSlots: [],
    aliases: { en: ["pool", "gym", "swimming"], roman: [], ur: [] },
  },
  {
    name: "Rooms", kind: "room", icon: "🛏️", color: "#4338ca", sortOrder: 6,
    timeSlots: [],
    aliases: { en: ["room", "rooms", "stay", "staycation"], roman: [], ur: [] },
  },
  {
    name: "D'Fusion Revolving Restaurant: A La Carte Menu", kind: "walkin", icon: "🥘", color: "#b45309", sortOrder: 7,
    timeSlots: [],
    aliases: { en: ["d'fusion", "d’fusion", "dfusion", "fusion restaurant", "revolving restaurant", "revolving a la carte", "d'fusion a la carte"], roman: [], ur: [] },
  },
  {
    name: "À la carte / Restaurant Reservation", kind: "walkin", icon: "🍷", color: "#be123c", sortOrder: 8,
    timeSlots: [],
    aliases: { en: ["a la carte", "ala carte", "alacarte", "restaurant reservation", "table reservation", "reservation"], roman: [], ur: [] },
  },
  {
    name: "Auditorium / Movie Night + Hi-Tea", kind: "slot", icon: "🎬", color: "#6d28d9", sortOrder: 9,
    timeSlots: [
      { label: "Full Day Booking", startTime: "09:00", endTime: "17:00" },
      { label: "10 AM - 12 PM", startTime: "10:00", endTime: "12:00" },
      { label: "2 PM - 4 PM", startTime: "14:00", endTime: "16:00" },
      { label: "6 PM - 8 PM", startTime: "18:00", endTime: "20:00" },
    ],
    aliases: { en: ["auditorium", "movie night", "movie night hi-tea"], roman: [], ur: [] },
  },
];

// Time windows staff already saved on the menu card as text ("3 PM - 5 PM") are kept when the service is first created.
async function slotsFromMenu(restaurantId, category, fallback) {
  const { parseConfiguredTimeSlots } = require("../services/fixedTimeSlots");
  const menu = await Menu.findOne({ restaurantId, category: category.name }).select("menuTimeSlots").lean();
  const parsed = menu?.menuTimeSlots?.length ? parseConfiguredTimeSlots(menu.menuTimeSlots) : null;
  return parsed || fallback;
}

async function seedCategories(restaurantId = DEFAULT_RESTAURANT_ID) {
  const existing = await Category.find({ restaurantId }).select("name").lean();
  const have = new Set(existing.map((item) => item.name));
  let created = 0;
  for (const base of DEFAULT_CATEGORIES) {
    if (have.has(base.name)) continue;
    const timeSlots = await slotsFromMenu(restaurantId, base, base.timeSlots);
    await Category.create({ ...base, timeSlots, restaurantId, mediaEnabled: true, active: true });
    created += 1;
  }
  return { created };
}

module.exports = { DEFAULT_CATEGORIES, seedCategories };
