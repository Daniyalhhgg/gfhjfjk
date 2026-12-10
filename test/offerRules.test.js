const test = require("node:test");
const assert = require("node:assert/strict");
const { typeOfPerk, perkRule, perkApplies, normalizePerk } = require("../services/offerRules");

const menu = (perks) => ({ grandestOffer: { perks } });

test("old perks are classified from their text, structured perks keep their type", () => {
  assert.equal(typeOfPerk({ text: "No hall rental for 75+ guests" }), "hall_waiver");
  assert.equal(typeOfPerk({ text: "Complimentary Standard Room for couple" }), "free_room");
  assert.equal(typeOfPerk({ text: "20% off restaurant bill", discountPercent: 20 }), "discount");
  assert.equal(typeOfPerk({ text: "One cake" }), "custom");
  assert.equal(typeOfPerk({ type: "custom", text: "hall rental" }), "custom");
});

test("a perk applies from its own guest minimum and never from an assumed number", () => {
  const m = menu([{ type: "hall_waiver", text: "Hall free", minimumGuests: 50 }]);
  assert.equal(perkApplies(m, "hall_waiver", 49), false);
  assert.equal(perkApplies(m, "hall_waiver", 50), true);
  assert.equal(perkApplies(menu([]), "hall_waiver", 500), false);
  assert.equal(perkRule(menu([]), "free_room").exists, false);
});

test("a perk with no minimum applies to any guest count", () => {
  assert.equal(perkApplies(menu([{ type: "free_room", text: "Room" }]), "free_room", 1), true);
});

test("normalizePerk gives the structured shape", () => {
  const perk = normalizePerk({ text: "20% off", discountPercent: 20 });
  assert.equal(perk.type, "discount");
  assert.equal(perk.value, 20);
});
