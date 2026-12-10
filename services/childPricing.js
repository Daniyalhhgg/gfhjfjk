// Child policy and price engine (step P4.11). Pure functions: no database, so every rule is easy to test.
// A policy has age bands. Each band is free, a percentage of the adult price, or a fixed price per child.
// A policy saved the old way (ageLimit and maxFreeChildren) is read as one free band.
const MAX_GUESTS = 500;

const round2 = (value) => Math.round(Number(value) * 100) / 100;
const isCount = (value) => Number.isInteger(value) && value >= 0;

const bandText = (band) => (band.minAge === band.maxAge ? `${band.minAge} years` : `${band.minAge} to ${band.maxAge} years`);

// Returns the bands of a policy, each with an id (its position) and a readable ageText.
const bandsOf = (policy) => {
  if (!policy || policy.enabled !== true) return [];
  let bands = Array.isArray(policy.bands) ? policy.bands.filter((band) => band && Number.isFinite(Number(band.minAge)) && Number.isFinite(Number(band.maxAge))) : [];
  if (!bands.length) {
    const limit = Number(policy.ageLimit);
    if (!Number.isFinite(limit) || limit < 1) return [];
    bands = [{ minAge: 0, maxAge: limit - 1, priceType: "free", value: 0, maxCount: policy.maxFreeChildren ?? null }];
  }
  return bands.map((band, index) => {
    const clean = {
      id: index,
      minAge: Number(band.minAge),
      maxAge: Number(band.maxAge),
      priceType: ["free", "percent", "fixed"].includes(band.priceType) ? band.priceType : "free",
      value: Number(band.value) || 0,
      maxCount: band.maxCount === null || band.maxCount === undefined ? null : Number(band.maxCount),
    };
    return { ...clean, label: String(band.label || "").trim() || bandText(clean), ageText: bandText(clean) };
  });
};

// Price of one child in a band.
const childUnitPrice = (band, adultPrice) => {
  if (band.priceType === "free") return 0;
  if (band.priceType === "percent") return round2((adultPrice * band.value) / 100);
  return round2(band.value);
};

// Finds the band a request points to: by id (number) or by label text.
const findBand = (bands, ref) => {
  if (typeof ref === "number" || /^\d+$/.test(String(ref ?? ""))) return bands.find((band) => band.id === Number(ref)) || null;
  const wanted = String(ref || "").trim().toLowerCase();
  return bands.find((band) => band.label.toLowerCase() === wanted || band.ageText.toLowerCase() === wanted) || null;
};

const need = (code, extra = {}) => ({ ok: false, code, ...extra });

// Works out the price. children is [{ band, count }]; nothing is guessed: a missing answer returns a code.
//   CHILD_COUNT_REQUIRED, GUARDIAN_REQUIRED, ADULTS_REQUIRED, CHILD_COUNT_INVALID, UNKNOWN_BAND, GUEST_LIMIT
const buildQuote = ({ unitPrice, adults, children, guardianAccompanied, policy }) => {
  const price = Number(unitPrice);
  if (!Number.isFinite(price) || price < 0) return need("PRICE_MISSING");
  if (!Number.isInteger(adults) || adults < 1) return need("ADULTS_REQUIRED");
  const bands = bandsOf(policy);
  const lines = [{ kind: "adults", count: adults, unitPrice: round2(price), amount: round2(price * adults) }];
  let guests = adults;
  let childTotal = 0;

  if (bands.length) {
    if (!Array.isArray(children)) return need("CHILD_COUNT_REQUIRED", { bands: bands.map(({ id, label, ageText }) => ({ id, label, ageText })) });
    const counts = new Map();
    for (const entry of children) {
      const band = findBand(bands, entry?.band);
      if (!band) return need("UNKNOWN_BAND", { band: entry?.band ?? null });
      if (!isCount(entry?.count)) return need("CHILD_COUNT_INVALID", { band: band.label });
      counts.set(band.id, (counts.get(band.id) || 0) + entry.count);
    }
    childTotal = [...counts.values()].reduce((sum, count) => sum + count, 0);
    if (policy.requiresGuardian && childTotal > 0 && typeof guardianAccompanied !== "boolean") return need("GUARDIAN_REQUIRED");
    const withGuardian = !policy.requiresGuardian || guardianAccompanied === true || childTotal === 0;
    for (const band of bands) {
      const count = counts.get(band.id) || 0;
      if (!count) continue;
      // Without the required guardian the concession is lost: every child pays the adult price.
      const concession = withGuardian ? Math.min(count, band.maxCount ?? count) : 0;
      const fullPrice = count - concession;
      const concessionPrice = childUnitPrice(band, price);
      if (concession) lines.push({ kind: "children", band: band.label, ageText: band.ageText, count: concession, priceType: band.priceType, unitPrice: concessionPrice, amount: round2(concessionPrice * concession) });
      if (fullPrice) lines.push({ kind: "children_full_price", band: band.label, ageText: band.ageText, count: fullPrice, priceType: "full", unitPrice: round2(price), amount: round2(price * fullPrice) });
    }
    guests += childTotal;
  } else if (Array.isArray(children)) {
    // No child policy: any children are ordinary paying guests.
    const extra = children.reduce((sum, entry) => sum + (isCount(entry?.count) ? entry.count : 0), 0);
    if (extra) {
      lines.push({ kind: "children_full_price", band: "", ageText: "", count: extra, priceType: "full", unitPrice: round2(price), amount: round2(price * extra) });
      guests += extra;
    }
  }
  if (guests > MAX_GUESTS) return need("GUEST_LIMIT", { limit: MAX_GUESTS });
  const total = round2(lines.reduce((sum, line) => sum + line.amount, 0));
  return { ok: true, total, guests, adults, children: childTotal, lines };
};

const MAX_BANDS = 8;

// Checks the age groups a manager saved. Returns { ok: true, bands } or { ok: false, message }.
const validateBands = (input) => {
  if (input === undefined || input === null) return { ok: true, bands: [] };
  if (!Array.isArray(input) || input.length > MAX_BANDS) return { ok: false, message: `Use at most ${MAX_BANDS} age groups.` };
  const bands = [];
  for (const [index, raw] of input.entries()) {
    const row = index + 1;
    const minAge = Number(raw?.minAge);
    const maxAge = Number(raw?.maxAge);
    if (![minAge, maxAge].every((age) => Number.isInteger(age) && age >= 0 && age <= 18)) return { ok: false, message: `Age group ${row}: ages must be whole numbers from 0 to 18.` };
    if (minAge > maxAge) return { ok: false, message: `Age group ${row}: the first age cannot be above the last age.` };
    const priceType = raw?.priceType;
    if (!["free", "percent", "fixed"].includes(priceType)) return { ok: false, message: `Age group ${row}: choose free, percent or fixed price.` };
    const value = priceType === "free" ? 0 : Number(raw?.value);
    if (!Number.isFinite(value) || value < 0 || (priceType === "percent" && value > 100)) return { ok: false, message: `Age group ${row}: the price value is not valid.` };
    const maxCount = raw?.maxCount === null || raw?.maxCount === undefined || raw?.maxCount === "" ? null : Number(raw.maxCount);
    if (maxCount !== null && (!Number.isInteger(maxCount) || maxCount < 1 || maxCount > 1000)) return { ok: false, message: `Age group ${row}: the child limit must be blank or a whole number from 1 to 1000.` };
    bands.push({ label: String(raw?.label || "").trim().slice(0, 60), minAge, maxAge, priceType, value, maxCount });
  }
  const sorted = [...bands].sort((a, b) => a.minAge - b.minAge);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].minAge <= sorted[i - 1].maxAge) return { ok: false, message: "Age groups cannot overlap." };
  }
  return { ok: true, bands: sorted };
};

module.exports = { validateBands, bandsOf, buildQuote, childUnitPrice, findBand, bandText, MAX_GUESTS };
