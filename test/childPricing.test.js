const test = require("node:test");
const assert = require("node:assert/strict");
const { buildQuote, bandsOf, validateBands } = require("../services/childPricing");
const { updateDraft, parseCount, parseEntries } = require("../services/bookingDraftService");
const { DEFAULT_KEYWORD_LISTS } = require("../seeds/keywordSeed");

const PRICE = 2285;
const bandPolicy = { enabled: true, requiresGuardian: true, bands: [
  { label: "", minAge: 0, maxAge: 4, priceType: "free" },
  { label: "", minAge: 5, maxAge: 10, priceType: "percent", value: 50 },
  { label: "Teen", minAge: 11, maxAge: 14, priceType: "fixed", value: 1000, maxCount: 2 },
] };
const legacyPolicy = { enabled: true, ageLimit: 5, maxFreeChildren: 2, requiresGuardian: false };
const entries = parseEntries(DEFAULT_KEYWORD_LISTS.find((item) => item.key === "number_words").words.en
  .concat(DEFAULT_KEYWORD_LISTS.find((item) => item.key === "number_words").words.roman, DEFAULT_KEYWORD_LISTS.find((item) => item.key === "number_words").words.ur));

// ---- quote table (scenarios 1-18) ---------------------------------------------------------------------------------
const quoteTable = [
  ["no policy, adults only", { adults: 4 }, null, 9140],
  ["no policy, children pay full", { adults: 2, children: [{ band: 0, count: 1 }] }, null, 6855],
  ["policy on, zero children", { adults: 7, children: [], guardianAccompanied: undefined }, bandPolicy, 15995],
  ["free band", { adults: 7, children: [{ band: 0, count: 2 }], guardianAccompanied: true }, bandPolicy, 15995],
  ["percent band", { adults: 2, children: [{ band: 1, count: 2 }], guardianAccompanied: true }, bandPolicy, 4570 + 2285],
  ["fixed band", { adults: 2, children: [{ band: "Teen", count: 1 }], guardianAccompanied: true }, bandPolicy, 4570 + 1000],
  ["fixed band over its limit pays full", { adults: 1, children: [{ band: 2, count: 3 }], guardianAccompanied: true }, bandPolicy, 2285 + 2000 + 2285],
  ["guardian absent: every child pays full", { adults: 1, children: [{ band: 0, count: 2 }], guardianAccompanied: false }, bandPolicy, 2285 * 3],
  ["bands by age text", { adults: 1, children: [{ band: "5 to 10 years", count: 1 }], guardianAccompanied: true }, bandPolicy, 2285 + 1142.5],
  ["two entries for one band add up", { adults: 1, children: [{ band: 0, count: 1 }, { band: 0, count: 1 }], guardianAccompanied: true }, bandPolicy, 2285],
  ["all bands together", { adults: 2, children: [{ band: 0, count: 1 }, { band: 1, count: 1 }, { band: 2, count: 1 }], guardianAccompanied: true }, bandPolicy, 4570 + 0 + 1142.5 + 1000],
  ["legacy policy, free children within the limit", { adults: 2, children: [{ band: 0, count: 2 }] }, legacyPolicy, 4570],
  ["legacy policy, extra child pays", { adults: 2, children: [{ band: 0, count: 3 }] }, legacyPolicy, 4570 + 2285],
  ["policy disabled ignores bands", { adults: 2, children: [] }, { enabled: false, bands: bandPolicy.bands }, 4570],
  ["decimal percent is rounded to 2 places", { adults: 1, children: [{ band: 0, count: 1 }], guardianAccompanied: true }, { ...bandPolicy, bands: [{ minAge: 5, maxAge: 10, priceType: "percent", value: 33.333 }] }, 2285 + 761.66],
  ["guardian not needed when the policy does not ask", { adults: 1, children: [{ band: 0, count: 1 }] }, { ...legacyPolicy, maxFreeChildren: null }, 2285],
  ["single-year band text", { adults: 1, children: [{ band: 0, count: 1 }], guardianAccompanied: true }, { enabled: true, requiresGuardian: true, bands: [{ minAge: 3, maxAge: 3, priceType: "free" }] }, 2285],
  ["many guests", { adults: 100, children: [{ band: 0, count: 20 }], guardianAccompanied: true }, bandPolicy, 228500],
];
for (const [name, input, policy, total] of quoteTable) {
  test(`quote: ${name}`, () => {
    const result = buildQuote({ unitPrice: PRICE, policy, ...input });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.total, total);
  });
}

// ---- codes (scenarios 19-24) --------------------------------------------------------------------------------------
const codeTable = [
  ["children not answered", { adults: 2 }, bandPolicy, "CHILD_COUNT_REQUIRED"],
  ["guardian not answered", { adults: 2, children: [{ band: 0, count: 1 }] }, bandPolicy, "GUARDIAN_REQUIRED"],
  ["no adults", { adults: 0, children: [] }, bandPolicy, "ADULTS_REQUIRED"],
  ["unknown age group", { adults: 1, children: [{ band: 9, count: 1 }], guardianAccompanied: true }, bandPolicy, "UNKNOWN_BAND"],
  ["negative count", { adults: 1, children: [{ band: 0, count: -1 }], guardianAccompanied: true }, bandPolicy, "CHILD_COUNT_INVALID"],
  ["too many guests", { adults: 900, children: [] }, bandPolicy, "GUEST_LIMIT"],
];
for (const [name, input, policy, code] of codeTable) {
  test(`quote code: ${name}`, () => {
    const result = buildQuote({ unitPrice: PRICE, policy, ...input });
    assert.equal(result.ok, false);
    assert.equal(result.code, code);
  });
}

test("bands read the old ageLimit policy as one free band with readable ages", () => {
  const bands = bandsOf(legacyPolicy);
  assert.equal(bands.length, 1);
  assert.equal(bands[0].ageText, "0 to 4 years");
  assert.equal(bands[0].maxCount, 2);
});

// ---- number words (scenarios 25-30) -------------------------------------------------------------------------------
const numberTable = [
  ["2", { status: "ok", value: 2 }], ["dono", { status: "ok", value: 2 }], ["teeno bachay", { status: "ok", value: 3 }],
  ["koi nahi", { status: "ok", value: 0 }], ["none", { status: "ok", value: 0 }], ["دو بچے", { status: "ok", value: 2 }],
  ["٣", { status: "ok", value: 3 }], ["7 log, 2 bachay", { status: "ambiguous", values: [2, 7] }], ["pata nahi", { status: "ok", value: 0 }],
  ["ek", { status: "ok", value: 1 }], ["hello", { status: "none" }],
];
for (const [text, expected] of numberTable) {
  test(`number words: "${text}"`, () => {
    const got = parseCount(text, entries);
    if (expected.values) { assert.equal(got.status, "ambiguous"); assert.deepEqual([...got.values].sort(), expected.values); } else assert.deepEqual(got, expected);
  });
}

// ---- conversations ------------------------------------------------------------------------------------------------
const hiTea = { name: "Hi-Tea Buffet", kind: "slot", active: true, timeSlots: [{ label: "4:00 PM - 6:00 PM", startTime: "16:00" }, { label: "6:00 PM - 8:00 PM", startTime: "18:00" }] };
const pool = { name: "Pool/Gym", kind: "walkin", active: true, timeSlots: [] };
const rooms = { name: "Rooms", kind: "room", active: true, timeSlots: [] };
const makeDeps = (policy = bandPolicy, service = hiTea) => {
  const state = { draft: null };
  return { state, deps: {
    restaurantId: "r1", customerPhone: "923001112233",
    getService: async (text) => [service, pool, rooms].find((item) => item.name.toLowerCase() === String(text).toLowerCase()) || null,
    getPricing: async () => ({ unitPrice: PRICE, childPolicy: policy }),
    numberEntries: () => entries, today: () => "2026-12-10",
    load: async () => (state.draft ? JSON.parse(JSON.stringify(state.draft)) : null),
    save: async (draft) => { state.draft = JSON.parse(JSON.stringify(draft)); },
    clear: async () => { state.draft = null; },
  } };
};

test("conversation: questions come in the fixed order", async () => {
  const { deps } = makeDeps();
  assert.equal((await updateDraft(deps, {})).nextQuestion, "ask_service");
  assert.equal((await updateDraft(deps, { category: "Hi-Tea Buffet" })).nextQuestion, "ask_date");
  assert.equal((await updateDraft(deps, { date: "2026-12-20" })).nextQuestion, "ask_slot");
  assert.equal((await updateDraft(deps, { slot: "6:00 PM - 8:00 PM" })).nextQuestion, "ask_adults");
  const children = await updateDraft(deps, { adultsText: "saat" });
  assert.equal(children.nextQuestion, "ask_children");
  assert.match(children.params.BANDS, /0 to 4 years/);
  assert.equal((await updateDraft(deps, { childrenText: "2" })).code, "CHILD_BAND_UNCLEAR");
  assert.equal((await updateDraft(deps, { children: [{ band: 0, count: 2 }] })).nextQuestion, "ask_guardian");
  const quoted = await updateDraft(deps, { guardianAccompanied: true });
  assert.equal(quoted.status, "quoted");
  assert.equal(quoted.quote.total, 7 * PRICE);
});

test("conversation: 'koi nahi' skips the guardian question", async () => {
  const { deps } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM", adults: 3 });
  const result = await updateDraft(deps, { childrenText: "koi nahi" });
  assert.equal(result.status, "quoted");
  assert.equal(result.quote.total, 3 * PRICE);
});

test("conversation: an unclear count is confirmed in one question and then used", async () => {
  const { deps } = makeDeps(legacyPolicy);
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM" });
  const confirm = await updateDraft(deps, { proposedCounts: { adults: 7, children: 2 } });
  assert.equal(confirm.nextQuestion, "confirm_counts");
  assert.deepEqual(confirm.params, { ADULTS: 7, CHILDREN: 2, TOTAL: 9 });
  const quoted = await updateDraft(deps, { confirmCounts: true });
  assert.equal(quoted.quote.total, 7 * PRICE);
});

test("conversation: a rejected confirmation asks for adults again", async () => {
  const { deps } = makeDeps(legacyPolicy);
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM" });
  await updateDraft(deps, { proposedCounts: { adults: 7, children: 2 } });
  assert.equal((await updateDraft(deps, { confirmCounts: false })).nextQuestion, "ask_adults");
});

test("conversation: an ambiguous answer is never guessed", async () => {
  const { deps } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM" });
  const result = await updateDraft(deps, { adultsText: "7 log, 2 bachay" });
  assert.equal(result.code, "COUNT_AMBIGUOUS");
  assert.equal(result.nextQuestion, "ask_count_again");
  assert.equal(result.draft.adults, null);
});

test("conversation: bad service, past date and wrong slot get their own codes", async () => {
  const { deps } = makeDeps();
  assert.equal((await updateDraft(deps, { category: "Spa" })).code, "SERVICE_UNKNOWN");
  assert.equal((await updateDraft(deps, { category: "Rooms" })).code, "SERVICE_NOT_SUPPORTED");
  assert.equal((await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-01" })).code, "DATE_PAST");
  assert.equal((await updateDraft(deps, { date: "tomorrow" })).code, "DATE_INVALID");
  assert.equal((await updateDraft(deps, { date: "2026-12-20", slot: "midnight" })).code, "SLOT_INVALID");
});

test("conversation: a walk-in service has no slot question", async () => {
  const { deps } = makeDeps(null, pool);
  await updateDraft(deps, { category: "Pool/Gym", date: "2026-12-20" });
  assert.equal((await updateDraft(deps, {})).nextQuestion, "ask_adults");
  assert.equal((await updateDraft(deps, { adults: 2 })).status, "quoted");
});

test("price never changes after confirm unless the customer changes a fact, and then it is reported", async () => {
  const { deps } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM", adults: 4, children: [] });
  const quoted = await updateDraft(deps, {});
  assert.equal(quoted.quote.total, 4 * PRICE);
  const confirmed = await updateDraft(deps, { confirm: true });
  assert.equal(confirmed.status, "confirmed");
  assert.equal((await updateDraft(deps, {})).quote.total, 4 * PRICE);
  const changed = await updateDraft(deps, { adults: 5 });
  assert.equal(changed.status, "quoted");
  assert.equal(changed.priceChanged, true);
  assert.equal(changed.previousTotal, 4 * PRICE);
  assert.equal(changed.quote.total, 5 * PRICE);
});

test("a confirm sent together with a change does not confirm", async () => {
  const { deps } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM", adults: 4, children: [] });
  const result = await updateDraft(deps, { confirm: true, adults: 6 });
  assert.equal(result.status, "quoted");
  assert.equal(result.quote.total, 6 * PRICE);
});

test("a confirm before any quote does nothing", async () => {
  const { deps } = makeDeps();
  const result = await updateDraft(deps, { confirm: true });
  assert.equal(result.status, "need_info");
});

test("reset clears the draft", async () => {
  const { deps, state } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet" });
  assert.equal((await updateDraft(deps, { reset: true })).status, "reset");
  assert.equal(state.draft, null);
});

test("changing the service clears the slot", async () => {
  const { deps } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM" });
  const result = await updateDraft(deps, { category: "Pool/Gym" });
  assert.equal(result.draft.slot, "");
});

// ---- saving age groups --------------------------------------------------------------------------------------------
test("age groups are cleaned and sorted when saved", () => {
  const result = validateBands([
    { minAge: 5, maxAge: 10, priceType: "percent", value: "50", label: " Kids " },
    { minAge: 0, maxAge: 4, priceType: "free", value: 99, maxCount: "" },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.bands.map((band) => [band.minAge, band.value, band.maxCount, band.label]), [[0, 0, null, ""], [5, 50, null, "Kids"]]);
});

test("age groups that overlap, run backwards or have bad prices are refused", () => {
  const bad = [
    [{ minAge: 0, maxAge: 5, priceType: "free" }, { minAge: 5, maxAge: 9, priceType: "free" }],
    [{ minAge: 6, maxAge: 2, priceType: "free" }],
    [{ minAge: 0, maxAge: 5, priceType: "percent", value: 120 }],
    [{ minAge: 0, maxAge: 5, priceType: "fixed", value: -1 }],
    [{ minAge: 0, maxAge: 5, priceType: "gift" }],
    [{ minAge: 0, maxAge: 19, priceType: "free" }],
    [{ minAge: 0, maxAge: 5, priceType: "free", maxCount: 0 }],
    new Array(9).fill({ minAge: 0, maxAge: 1, priceType: "free" }),
  ];
  for (const input of bad) assert.equal(validateBands(input).ok, false);
});

test("no age groups is allowed (the old policy keeps working)", () => {
  assert.deepEqual(validateBands(undefined), { ok: true, bands: [] });
  assert.deepEqual(validateBands([]), { ok: true, bands: [] });
});

// ---- the words the customer reads ---------------------------------------------------------------------------------
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const { draftText } = require("../services/bookingQuoteText");

test("a quote is written from the templates, in the customer's language, with server numbers", async () => {
  MessageTemplate.find = () => ({ lean: async () => [] });
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en", currencySymbol: "Rs", locale: "en-US" } }) }) });
  const quote = buildQuote({ unitPrice: PRICE, adults: 7, children: [{ band: 0, count: 2 }], guardianAccompanied: true, policy: bandPolicy });
  const english = await draftText({ status: "quoted", quote }, "en", "text-hotel");
  assert.match(english, /7 adults × Rs 2,285 = Rs 15,995/);
  assert.match(english, /2 children \(0 to 4 years\) free/);
  assert.match(english, /Total: Rs 15,995/);
  assert.match(english, /Shall I confirm this booking\?/);
  const roman = await draftText({ status: "quoted", quote }, "roman", "text-hotel");
  assert.match(roman, /7 bade/);
  assert.match(roman, /Kul raqam/);
});

test("a question is written from its template key and a confirmed quote has no second question", async () => {
  const asked = await draftText({ status: "need_info", nextQuestion: "ask_children", params: { BANDS: "0 to 4 years" } }, "en", "text-hotel");
  assert.match(asked, /0 to 4 years/);
  const quote = buildQuote({ unitPrice: PRICE, adults: 2, children: [], policy: bandPolicy });
  const confirmed = await draftText({ status: "confirmed", quote }, "en", "text-hotel");
  assert.doesNotMatch(confirmed, /Shall I confirm/);
  assert.equal(await draftText({ status: "error" }, "en", "text-hotel"), "");
});

test("fresh:true starts a new booking and forgets the old draft", async () => {
  const { deps, state } = makeDeps();
  await updateDraft(deps, { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "4:00 PM - 6:00 PM", adults: 4, children: [] });
  assert.equal(state.draft.status, "quoted");
  const result = await updateDraft(deps, { fresh: true, category: "Pool/Gym" });
  assert.equal(result.draft.category, "Pool/Gym");
  assert.equal(result.draft.adults, null);
  assert.equal(result.draft.status, "collecting");
});
