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

// Colours the first version of the seed saved, replaced only where staff never changed them.
const FIRST_SEED_COLORS = {"Hi-Tea Buffet": "#c2410c", "Dinner Buffet": "#7c2d12", "Wedding Package": "#9d174d", "Corporate": "#1d4ed8", "Pool/Gym": "#0e7490", "Rooms": "#4338ca", "D'Fusion Revolving Restaurant: A La Carte Menu": "#b45309", "À la carte / Restaurant Reservation": "#be123c", "Auditorium / Movie Night + Hi-Tea": "#6d28d9"};

const DEFAULT_CATEGORIES = [
  {
    name: "Hi-Tea Buffet", keywords: {"en": ["hi tea", "hi-tea", "hitea", "afternoon tea", "high tea", "tea buffet", "tea party", "evening tea", "snacks tea"], "roman": [], "ur": ["چائے", "ہائی ٹی", "ٹی بفے"]}, shortName: "Hi-Tea", template: "buffet", menuTheme: {"primary": "#164B36", "gold": "#D5C77A", "background": "#F3F2E9", "label": "Tea • Cake • Sandwiches", "motif": "🫖  🍰  🥪"}, kind: "slot", icon: "☕", color: "#E8960B", sortOrder: 1,
    timeSlots: THREE_HOUR_SLOTS,
    aliases: { en: ["hi tea", "hi-tea", "hitea", "high tea"], roman: [], ur: [] },
  },
  {
    name: "Dinner Buffet", keywords: {"en": ["dinner", "evening dinner", "supper", "night dinner"], "roman": ["raat ka khana"], "ur": ["ڈنر", "رات کا کھانا"]}, shortName: "Dinner", template: "buffet", menuTheme: {"primary": "#182B50", "gold": "#D5B76A", "background": "#EEF1F8", "label": "Navy • Gold • Cream", "motif": "✦  🍛  ✦"}, kind: "slot", icon: "🍽️", color: "#5B4FD6", sortOrder: 2,
    timeSlots: [
      { label: "7 PM - 8:30 PM", startTime: "19:00", endTime: "20:30" },
      { label: "9 PM - 10:30 PM", startTime: "21:00", endTime: "22:30" },
    ],
    aliases: { en: ["dinner", "dinner buffet", "buffet"], roman: [], ur: [] },
  },
  {
    name: "Wedding Package", keywords: {"en": ["wedding", "reception", "function", "banquet"], "roman": ["shaadi", "shadi", "nikah", "walima", "barat", "baraat", "mehndi"], "ur": ["شادی", "نکاح", "ولیمہ", "ریسیپشن"]}, shortName: "Wedding", template: "wedding", menuLabel: "Wedding Special", menuTheme: {"primary": "#6D1F35", "gold": "#D9B66F", "background": "#F8EDEB", "label": "Floral • Maroon • Gold", "motif": "❀  ✦  ❀"}, slotKey: "Wedding", kind: "event", icon: "💍", color: "#9D174D", sortOrder: 3,
    timeSlots: [
      { label: "1 PM - 4 PM", startTime: "13:00", endTime: "16:00" },
      { label: "7 PM - 10 PM", startTime: "19:00", endTime: "22:00" },
    ],
    aliases: { en: ["wedding", "wedding package", "wedding hall"], roman: [], ur: [] },
  },
  {
    name: "Corporate", keywords: {"en": ["corporate", "conference", "board room", "boardroom", "meeting room", "seminar", "business event"], "roman": [], "ur": []}, shortName: "Corporate", template: "corporate", menuLabel: "Corporate Menu", menuTheme: {"primary": "#24211B", "gold": "#C5A35A", "background": "#F3F0E7", "label": "Black • Gold • Cream", "motif": "✦  🍽️  ✦"}, kind: "event", icon: "💼", color: "#1D4ED8", sortOrder: 4,
    timeSlots: [],
    aliases: { en: ["corporate", "board room", "boardroom", "meeting"], roman: [], ur: [] },
  },
  {
    name: "Pool/Gym", keywords: {"en": ["pool", "swimming", "swim", "poolside", "gym"], "roman": [], "ur": ["پول", "سوئمنگ", "تیراکی"]}, shortName: "Pool", template: "standard", kind: "walkin", icon: "🏊", color: "#1565C0", sortOrder: 5,
    timeSlots: [],
    aliases: { en: ["pool", "gym", "swimming"], roman: [], ur: [] },
  },
  {
    name: "Rooms", keywords: {"en": ["room", "rooms", "stay", "accommodation", "check-in", "check in", "check-out", "check out", "bedroom"], "roman": ["kamra", "kamre"], "ur": ["کمرہ", "کمرے"]}, shortName: "Rooms", template: "rooms", menuLabel: "Rooms (Family Staycation)", menuTheme: {"primary": "#1D5C43", "gold": "#D5B76A", "background": "#F1F3E8", "label": "Green • Gold • Cream", "motif": "⌂  ✦  🛏️"}, kind: "room", icon: "🛏️", color: "#0EA877", sortOrder: 6,
    timeSlots: [],
    aliases: { en: ["room", "rooms", "stay", "staycation"], roman: [], ur: [] },
  },
  {
    name: "D'Fusion Revolving Restaurant: A La Carte Menu", shortName: "D'Fusion", template: "restaurant", menuTheme: {"primary": "#1B3D38", "gold": "#D4B569", "background": "#F7F4ED", "label": "Fusion • Dining • Revolving View", "motif": "🍽️  ✨  🌙"}, kind: "walkin", icon: "🥘", color: "#D97706", sortOrder: 7,
    timeSlots: [],
    aliases: { en: ["d'fusion", "d’fusion", "dfusion", "fusion restaurant", "revolving restaurant", "revolving a la carte", "d'fusion a la carte"], roman: [], ur: [] },
  },
  {
    name: "À la carte / Restaurant Reservation", keywords: {"en": ["restaurant", "a la carte", "à la carte", "ala carte", "table reservation", "table booking", "restaurant booking"], "roman": [], "ur": []}, shortName: "A La Carte", template: "restaurant", kind: "walkin", icon: "🍷", color: "#D97706", sortOrder: 8,
    timeSlots: [],
    aliases: { en: ["a la carte", "ala carte", "alacarte", "restaurant reservation", "table reservation", "reservation"], roman: [], ur: [] },
  },
  {
    name: "Auditorium / Movie Night + Hi-Tea", keywords: {"en": ["auditorium", "movie night", "cinema", "movie", "screening"], "roman": [], "ur": []}, shortName: "Auditorium", template: "movie", kind: "slot", icon: "🎬", color: "#7C3AED", sortOrder: 9,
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
  const existing = await Category.find({ restaurantId }).lean();
  const have = new Map(existing.map((item) => [item.name, item]));
  let created = 0;
  for (const base of DEFAULT_CATEGORIES) {
    if (have.has(base.name)) {
      // Services saved by an earlier version get the newer fields, only where nothing is saved yet.
      const saved = have.get(base.name);
      const missing = {};
      if (!saved.template) missing.template = base.template;
      if (!saved.slotKey && base.slotKey) missing.slotKey = base.slotKey;
      if (!saved.menuLabel && base.menuLabel) missing.menuLabel = base.menuLabel;
      if (saved.color === FIRST_SEED_COLORS[base.name]) missing.color = base.color;
      if (!saved.keywords && base.keywords) missing.keywords = base.keywords;
      if (!saved.shortName && base.shortName) missing.shortName = base.shortName;
      if (!saved.menuTheme && base.menuTheme) missing.menuTheme = base.menuTheme;
      if (Object.keys(missing).length) await Category.updateOne({ _id: saved._id }, { $set: missing });
      continue;
    }
    const timeSlots = await slotsFromMenu(restaurantId, base, base.timeSlots);
    await Category.create({ ...base, timeSlots, restaurantId, mediaEnabled: true, active: true });
    created += 1;
  }
  return { created };
}

module.exports = { DEFAULT_CATEGORIES, seedCategories };
