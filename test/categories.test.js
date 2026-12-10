const test = require("node:test");
const assert = require("node:assert/strict");
const Category = require("../models/Category");
const service = require("../services/categoryService");
const { getCategoryTimeSlots } = require("../services/fixedTimeSlots");
const menuCategoryForPackage = require("../utils/menuCategory");
const { DEFAULT_CATEGORIES } = require("../seeds/categorySeed");

const rows = (extra = []) => [...DEFAULT_CATEGORIES.map((item) => ({ ...item, active: true })), ...extra];
const useRows = (list) => {
  Category.find = () => ({ sort: () => ({ lean: async () => list }) });
  service.clearCategoryCache();
};

test("a service is found by its name or an alias, and the longest alias wins", async () => {
  useRows(rows());
  const list = await service.loadCategories("hotel-a");
  assert.equal(service.matchCategory(list, "hi tea").name, "Hi-Tea Buffet");
  assert.equal(service.matchCategory(list, "Wedding").name, "Wedding Package");
  assert.equal(service.matchCategory(list, "dinner buffet for 12 people").name, "Dinner Buffet");
  assert.equal(service.matchCategory(list, "D'Fusion Revolving Restaurant: A La Carte Menu").name, "D'Fusion Revolving Restaurant: A La Carte Menu");
  assert.equal(service.matchCategory(list, "spa day"), null);
});

test("a new service added in the CRM is valid without any code change", async () => {
  useRows(rows([{ name: "Spa Day", kind: "slot", active: true, aliases: { en: ["spa"] }, timeSlots: [{ label: "10 AM - 12 PM", startTime: "10:00", endTime: "12:00" }] }]));
  assert.equal((await service.assertValid("Spa Day", { restaurantId: "hotel-b" })).name, "Spa Day");
  assert.equal((await service.assertValid("spa", { restaurantId: "hotel-b" })).name, "Spa Day");
});

test("an unknown service is refused with SERVICE_UNKNOWN and a switched-off one with SERVICE_INACTIVE", async () => {
  useRows(rows([{ name: "Old Offer Night", kind: "slot", active: false, aliases: {} }]));
  await assert.rejects(service.assertValid("Skydiving", { restaurantId: "hotel-c" }), (error) => error.code === "SERVICE_UNKNOWN");
  await assert.rejects(service.assertValid("Old Offer Night", { restaurantId: "hotel-c" }), (error) => error.code === "SERVICE_INACTIVE");
  assert.equal((await service.findServiceProblem("", { restaurantId: "hotel-c" })), null);
  assert.equal((await service.findServiceProblem("Old Offer Night", { restaurantId: "hotel-c" })).code, "SERVICE_INACTIVE");
  assert.equal((await service.assertValid("Old Offer Night", { restaurantId: "hotel-c", requireActive: false })).name, "Old Offer Night");
});

test("time slots come from the service record, so editing them changes the windows", async () => {
  const edited = rows().map((item) => item.name === "Hi-Tea Buffet" ? { ...item, timeSlots: [{ label: "4 PM - 6 PM", startTime: "16:00", endTime: "18:00" }] } : item);
  useRows(edited);
  await service.loadCategories();
  assert.deepEqual(getCategoryTimeSlots("Hi-Tea Buffet", []).map((slot) => slot.startTime), ["16:00"]);
  // the wedding calendar key still reaches the Wedding Package service
  assert.equal(getCategoryTimeSlots("Wedding", []).length, 2);
  assert.equal(menuCategoryForPackage("Wedding"), "Wedding Package");
});

test("before the first seed the built-in windows keep the calendar working", () => {
  service.clearCategoryCache();
  assert.equal(getCategoryTimeSlots("Hi-Tea Buffet", []).length, 3);
  assert.equal(getCategoryTimeSlots("Hi-Tea Buffet", ["1 PM - 2 PM"]).length, 1);
});

test("service input is checked: overlap, times, guest range, advance percent, duplicate name", () => {
  const ok = { name: "Brunch", kind: "slot", timeSlots: [{ startTime: "10:00", endTime: "12:00" }, { startTime: "12:00", endTime: "14:00" }] };
  const saved = service.validateCategoryInput(ok);
  assert.equal(saved.timeSlots[0].label, "10:00 - 12:00");
  const bad = (change, text) => assert.throws(() => service.validateCategoryInput({ ...ok, ...change }), (error) => error.code === "SERVICE_INVALID" && error.message.includes(text));
  bad({ timeSlots: [{ startTime: "10:00", endTime: "12:00" }, { startTime: "11:00", endTime: "13:00" }] }, "overlap");
  bad({ timeSlots: [{ startTime: "12:00", endTime: "10:00" }] }, "end after");
  bad({ timeSlots: [{ startTime: "9am", endTime: "10:00" }] }, "HH:MM");
  bad({ minGuests: 10, maxGuests: 5 }, "Minimum guests");
  bad({ advancePercent: 150 }, "between 0 and 100");
  bad({ name: "" }, "name is required");
  bad({ kind: "mystery" }, "kind");
  assert.throws(() => service.validateCategoryInput(ok, { others: [{ name: "brunch" }] }), (error) => error.message.includes("already"));
});

test("menu editor type, menu label and theme are checked and cleaned", () => {
  const saved = service.validateCategoryInput({ name: "Spa Day", kind: "slot", template: "standard", menuLabel: " Spa menu ", menuTheme: { primary: "#112233", extra: "x" } });
  assert.equal(saved.menuLabel, "Spa menu");
  assert.deepEqual(Object.keys(saved.menuTheme), ["primary", "gold", "background", "label", "motif"]);
  assert.equal(service.validateCategoryInput({ name: "Plain", kind: "slot" }).template, "standard");
  assert.throws(() => service.validateCategoryInput({ name: "Bad", kind: "slot", template: "mystery" }), (error) => error.code === "SERVICE_INVALID");
});

test("a service added in the CRM with no windows has none, while built-in services keep their old windows", async () => {
  useRows(rows([{ name: "Walk-in Spa", kind: "walkin", active: true, aliases: {}, timeSlots: [] }]));
  await service.loadCategories();
  assert.deepEqual(getCategoryTimeSlots("Walk-in Spa", []), []);
  assert.equal(service.timeSlotsFor("Walk-in Spa")?.length, 0);
  assert.equal(service.timeSlotsFor("Pool/Gym"), null);
});
