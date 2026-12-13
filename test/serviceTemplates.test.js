// HANDOVER 5.B.1: the menu, booking and wedding controllers tell services apart by their record (editor type,
// calendar key, kind), never by the service's name, so staff can rename a service without breaking it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Category = require("../models/Category");
const Menu = require("../models/Menu");
const service = require("../services/categoryService");
const { DEFAULT_CATEGORIES } = require("../seeds/categorySeed");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const useRows = (list) => {
  Category.find = () => ({ sort: () => ({ lean: async () => list }) });
  service.clearCategoryCache();
};
const renamed = () => DEFAULT_CATEGORIES.map((item) => ({
  ...item,
  active: true,
  // Staff renamed every special service; only the record (template, slotKey, kind) still says what it is.
  name: { wedding: "Shaadi Halls", corporate: "Business Events", rooms: "Family Stays", restaurant: `Dining ${item.sortOrder}`, movie: "Cinema Evenings" }[item.template] || item.name,
}));

test("templateOf reads the record, and an older record without a template takes the built-in one of the same name", () => {
  assert.equal(service.templateOf({ name: "Anything", template: "wedding" }), "wedding");
  assert.equal(service.templateOf({ name: "Wedding Package" }), "wedding", "a record saved before templates existed");
  assert.equal(service.templateOf({ name: "Spa Day" }), "standard");
  assert.equal(service.templateOf(null), null);
});

test("the wedding, corporate and room services are found by their record whatever they are called", async () => {
  useRows(renamed());
  await service.loadCategories();
  assert.equal(service.serviceForTemplateSync("wedding").name, "Shaadi Halls");
  assert.equal((await service.serviceForTemplate("corporate")).name, "Business Events");
  assert.equal(service.serviceOfKindSync("room").name, "Family Stays");
  assert.equal(service.templateOfNameSync("Cinema Evenings"), "movie");
  assert.equal(service.serviceForTemplateSync("nothing-like-this"), null);
});

test("an active service wins over a switched-off one with the same editor type", async () => {
  useRows([{ name: "Old Weddings", template: "wedding", active: false }, { name: "New Weddings", template: "wedding", active: true }]);
  await service.loadCategories();
  assert.equal(service.serviceForTemplateSync("wedding").name, "New Weddings");
});

test("the wedding service books under its calendar key, also when the saved record has no key yet", async () => {
  useRows(renamed());
  await service.loadCategories();
  const wedding = service.serviceForTemplateSync("wedding");
  assert.equal(service.slotKeyOf(wedding), "Wedding", "the seeded key");
  assert.equal(service.slotKeyOf({ name: "Wedding Package", slotKey: "" }), "Wedding", "older record: built-in key of the same name");
  assert.equal(service.slotKeyOf({ name: "Spa Day" }), "Spa Day");
  assert.equal(service.serviceForSlotKeySync("Wedding").name, "Shaadi Halls", "a booking saved under the key maps back to the service");
  assert.equal(service.serviceForSlotKeySync("Business Events"), null, "a key that is already a service name is left alone");
  assert.equal(service.findByExactName(service.peekCategories(), "shaadi  halls").name, "Shaadi Halls");
  assert.equal(service.findByExactName(service.peekCategories(), "shaadi"), null, "exact names only, no partial match");
});

test("menu fields are allowed by the service's editor type, so a renamed wedding service keeps its wedding fields", async (t) => {
  useRows(renamed());
  const menuController = require("../controllers/menuController");
  const originalUpdate = Menu.findOneAndUpdate;
  const saved = [];
  Menu.findOneAndUpdate = async (filter, update) => { saved.push({ filter, update }); return { category: filter.category, ...update.$set }; };
  t.after(() => { Menu.findOneAndUpdate = originalUpdate; });
  const call = async (category, body) => {
    const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; return this; } };
    await menuController.upsertMenu({ params: { category }, body, admin: { restaurantId: "hotel-t", _id: "admin-1" }, app: { get: () => null } }, res);
    return res;
  };
  const options = { weddingSaladOptions: ["Russian salad"] };
  const ok = await call("Shaadi Halls", options);
  assert.equal(ok.statusCode, 200, JSON.stringify(ok.body));
  assert.equal(saved.at(-1).filter.category, "Shaadi Halls");

  const refused = await call("Dinner Buffet", options);
  assert.equal(refused.statusCode, 400);
  assert.match(refused.body.message, /wedding menu/);
  assert.doesNotMatch(refused.body.message, /Wedding Package/);

  assert.equal((await call("Business Events", { corporateTaxPercent: 16 })).statusCode, 200);
  assert.equal((await call("Dinner Buffet", { corporateTaxPercent: 16 })).statusCode, 400);
  assert.equal((await call("Family Stays", { roomPriceBasis: "per night" })).statusCode, 200);
  assert.equal((await call("Dining 7", { restaurantPriceBasis: "per deal" })).statusCode, 200);
  assert.equal((await call("Cinema Evenings", { auditoriumMinimumGuests: 10 })).statusCode, 200);
  assert.equal((await call("Family Stays", { auditoriumMinimumGuests: 10 })).statusCode, 400);
});

test("the bot's menu text picks the wedding, corporate and room lines by editor type", async (t) => {
  useRows(renamed());
  const menuController = require("../controllers/menuController");
  const originalFind = Menu.find;
  const menus = [
    { category: "Shaadi Halls", title: "Weddings", weddingSaladOptions: ["Russian salad"], extraPrices: [] },
    { category: "Business Events", title: "Business", corporateMenuPreferences: ["Working lunch"] },
    { category: "Family Stays", title: "Stays", roomCheckInTime: "2:00 PM", dishes: ["Breakfast"] },
    // A menu saved under an old name that no service has any more keeps the built-in editor type of that name.
    { category: "Wedding Package", title: "Old wedding card", weddingDessertOptions: ["Kheer"] },
    { category: "Dinner Buffet", title: "Dinner", weddingSaladOptions: ["Should not show"] },
  ];
  Menu.find = () => ({ sort: () => ({ lean: async () => menus }) });
  t.after(() => { Menu.find = originalFind; });
  const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; return this; } };
  await menuController.getPublicMenus({ restaurantId: "hotel-t", query: {} }, res);
  const text = Object.fromEntries(res.body.data.map((menu) => [menu.category, menu.whatsappText]));
  assert.match(text["Shaadi Halls"], /Salad choices: Russian salad/);
  assert.match(text["Business Events"], /Menu preferences: Working lunch/);
  assert.match(text["Family Stays"], /Check-in: 2:00 PM/);
  assert.match(text["Wedding Package"], /Dessert choices: Kheer/);
  assert.doesNotMatch(text["Dinner Buffet"], /Salad choices/);
});

test("the menu, booking and wedding controllers name no service", () => {
  const names = ["Hi-Tea Buffet", "Hi Tea Buffet", "Dinner Buffet", "D'Fusion", "Wedding Package", "Pool/Gym", "Auditorium / Movie"];
  for (const file of ["controllers/menuController.js", "controllers/bookingController.js", "controllers/weddingController.js"]) {
    const source = read(file);
    for (const name of names) assert.equal(source.includes(name), false, `${file} still names "${name}"`);
    assert.doesNotMatch(source, /=== "Rooms"|!== "Rooms"|=== "Corporate"|!== "Corporate"|\? "Rooms"/, `${file} compares with a service name`);
  }
});

test("the seed fills a missing calendar key on a saved service, like it fills a missing template", () => {
  assert.match(read("seeds/categorySeed.js"), /if \(!saved\.slotKey && base\.slotKey\) missing\.slotKey = base\.slotKey;/);
});
