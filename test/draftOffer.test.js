const test = require("node:test");
const assert = require("node:assert/strict");
const { updateDraft } = require("../services/bookingDraftService");
const offers = require("../services/offers");

const SERVICE = { name: "Hi-Tea Buffet", kind: "slot", active: true, timeSlots: [{ label: "3-5 PM", startTime: "15:00" }] };
const OFFER = { _id: "o1", title: "Winter Special", code: "WINTER15", type: "percent", value: 15, appliesTo: "per_person", minGuests: 4, isActive: true };

const deps = (overrides = {}) => {
  let stored = null;
  return {
    restaurantId: "h", customerPhone: "923001234567",
    getService: async () => SERVICE,
    getPricing: async () => ({ unitPrice: 2000, childPolicy: null }),
    numberEntries: () => [],
    today: () => "2026-12-11",
    load: async () => stored,
    save: async (draft) => { stored = { ...draft }; },
    clear: async () => { stored = null; },
    findOffer: async () => OFFER,
    offerRefusedReason: async (offer, guests) => offers.unusableReason(offer, { guests }),
    applyOffer: offers.applyOffer,
    ...overrides,
  };
};

const full = { category: "Hi-Tea Buffet", date: "2026-12-20", slot: "3-5 PM", adults: 7, childrenAnswered: true };

test("an offer the customer names lowers the quote the server gives", async () => {
  const shared = deps();
  await updateDraft(shared, full);
  const result = await updateDraft(shared, { offer: "winter special" });
  assert.equal(result.status, "quoted");
  assert.equal(result.quote.totalBeforeOffer, 14000);
  assert.equal(result.quote.total, 11900);
  assert.equal(result.quote.offer.title, "Winter Special");
  assert.equal(result.quote.offer.discount, 2100);
  assert.ok(result.quote.lines.some((line) => line.kind === "offer" && line.amount === -2100));
});

test("an offer that does not fit is refused and the normal price stands", async () => {
  const shared = deps();
  const result = await updateDraft(shared, { ...full, adults: 2, offer: "winter special" });
  assert.equal(result.quote.total, 4000, "two guests pay the normal price");
  assert.equal(result.quote.offerRefused, "OFFER_MIN_GUESTS");
  assert.equal(result.quote.offer, undefined);
});

test("an offer nobody can find is reported, not guessed", async () => {
  const shared = deps({ findOffer: async () => null });
  const result = await updateDraft(shared, { ...full, offer: "summer sale" });
  assert.equal(result.quote.offerRefused, "OFFER_NOT_FOUND");
  assert.equal(result.quote.total, 14000);
});

test("changing the offer gives a new quote, and the confirmed price never moves on its own", async () => {
  const shared = deps();
  await updateDraft(shared, { ...full, offer: "winter special" });
  const confirmed = await updateDraft(shared, { confirm: true });
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.quote.total, 11900);
  const again = await updateDraft(shared, {});
  assert.equal(again.quote.total, 11900);
});

test("without the offer helpers the quote is the plain price", async () => {
  const shared = deps({ findOffer: undefined });
  const result = await updateDraft(shared, { ...full, offer: "winter special" });
  assert.equal(result.quote.total, 14000);
});
