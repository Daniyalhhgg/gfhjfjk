// Offer perks as structured rules (step P2.6).
// A perk is { type, minimumGuests, value, text }. type is one of PERK_TYPES.
// Perks saved before this change have no type; typeOfPerk() works it out from the text, so old menus keep working
// and the menu editor can save the type the next time staff open the offer.
const PERK_TYPES = Object.freeze(['hall_waiver', 'free_room', 'discount', 'custom']);

const LEGACY_TEXT_RULES = [
  ['hall_waiver', /hall rental|no hall rental/i],
  ['free_room', /standard room|complimentary room|free room/i],
];

const typeOfPerk = (perk) => {
  if (!perk) return 'custom';
  if (PERK_TYPES.includes(perk.type)) return perk.type;
  const text = String(perk.text || '');
  const legacy = LEGACY_TEXT_RULES.find(([, pattern]) => pattern.test(text));
  if (legacy) return legacy[0];
  return Number(perk.discountPercent) > 0 ? 'discount' : 'custom';
};

const perksOfType = (menu, type) => (menu?.grandestOffer?.perks || []).filter((perk) => typeOfPerk(perk) === type);

// The perk of this type and the guest count it starts at. A perk without a minimum applies to every guest count.
// With no perk of this type the offer does not include it, so nothing is assumed.
const perkRule = (menu, type) => {
  const perk = perksOfType(menu, type)[0];
  if (!perk) return { exists: false, minimumGuests: null, perk: null };
  const minimum = Number(perk.minimumGuests);
  return { exists: true, minimumGuests: Number.isFinite(minimum) && minimum > 0 ? minimum : 1, perk };
};

const perkApplies = (menu, type, guests) => {
  const rule = perkRule(menu, type);
  return rule.exists && Number(guests) >= rule.minimumGuests;
};

// Turns an old-style perk into the structured shape (used by the menu save and the migration script).
const normalizePerk = (perk) => ({
  type: typeOfPerk(perk),
  text: String(perk?.text || '').trim(),
  minimumGuests: perk?.minimumGuests ?? null,
  value: perk?.value ?? perk?.discountPercent ?? null,
  discountPercent: perk?.discountPercent ?? null,
});

module.exports = { PERK_TYPES, typeOfPerk, perksOfType, perkRule, perkApplies, normalizePerk };
