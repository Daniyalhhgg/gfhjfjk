const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { getCategoryTimeSlots, CATEGORY_TIME_SLOTS, FIXED_TIME_SLOTS } = require("../services/fixedTimeSlots");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("the slot windows of older services are seed data, not code", () => {
  assert.ok(CATEGORY_TIME_SLOTS["Hi-Tea Buffet"], "the old windows are still available as a fallback");
  assert.doesNotMatch(read("services/fixedTimeSlots.js"), /Hi-Tea Buffet|Dinner Buffet/, "no service name may be written in the file");
  assert.doesNotMatch(read("services/availabilityService.js"), /Hi-Tea Buffet|Pool\/Gym|Wedding Package/);
  assert.doesNotMatch(read("controllers/slotController.js"), /Hi-Tea Buffet/);
});

test("a service with no saved windows still gets the old ones; an unknown one gets the plain windows", () => {
  assert.deepEqual(getCategoryTimeSlots("Dinner Buffet").map((slot) => slot.label), ["7 PM - 8:30 PM", "9 PM - 10:30 PM"]);
  assert.deepEqual(getCategoryTimeSlots("A Brand New Service"), FIXED_TIME_SLOTS);
  assert.deepEqual(getCategoryTimeSlots(""), FIXED_TIME_SLOTS, "no service named means the plain windows, not a guess");
});

test("the slot screens fall back to the hotel's own first service, whatever it is called", () => {
  const source = read("controllers/slotController.js");
  assert.match(source, /const defaultSlotCategory = async \(restaurantId\) => \(await slotKeys\(restaurantId\)\)\[0\]/);
  assert.match(source, /req\.query\.category \|\| CATEGORIES\[0\]/);
  assert.match(source, /No service with time slots is set up yet/);
});

test("the package text of an older booking is matched from seed data", () => {
  const patterns = require("../seeds/data/legacy-package-patterns.json");
  const names = require("../seeds/data/legacy-menu-names.json");
  assert.equal(patterns["Pool/Gym"], "pool|gym|swim");
  assert.equal(names.Wedding, "Wedding Package");
});

test("a booking's service name is normalised by the Services page first, then by the old spellings", () => {
  const Booking = require("../models/Booking");
  const categoryService = require("../services/categoryService");
  const original = categoryService.peekCategories;
  categoryService.peekCategories = () => [{ name: "Hi-Tea Buffet", aliases: ["hi tea", "hitea"], active: true }];
  try {
    // Run the schema's own pre-save hook, the same one a real save runs.
    const run = (doc) => Booking.schema.s.hooks.execPreSync("save", doc);
    const fromServices = new Booking({ restaurantId: "h", customerPhone: "923001234567", customerName: "A", package: "hi tea", bookingDate: new Date() });
    run(fromServices);
    assert.equal(fromServices.package, "Hi-Tea Buffet");

    categoryService.peekCategories = () => [];
    const fromLegacy = new Booking({ restaurantId: "h", customerPhone: "923001234567", customerName: "A", package: "movie night", bookingDate: new Date() });
    run(fromLegacy);
    assert.equal(fromLegacy.package, "Auditorium / Movie Night + Hi-Tea", "an old spelling still works");

    const unknown = new Booking({ restaurantId: "h", customerPhone: "923001234567", customerName: "A", package: "Menu 7", bookingDate: new Date() });
    run(unknown);
    assert.equal(unknown.package, "Menu 7", "what the hotel does not know is left exactly as written");
  } finally {
    categoryService.peekCategories = original;
  }
});

test("the old service spellings are seed data", () => {
  const aliases = require("../seeds/data/legacy-package-aliases.json");
  assert.equal(aliases["movie night"], "Auditorium / Movie Night + Hi-Tea");
  assert.doesNotMatch(read("models/Booking.js"), /"hi tea buffet"|"dinner buffet"/);
});
