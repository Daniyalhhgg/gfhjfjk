const test = require("node:test");
const assert = require("node:assert/strict");
const offers = require("../services/offers");
const { checkBookingPrice } = require("../services/pricing");
const Menu = require("../models/Menu");

const TZ = "Asia/Karachi";
const at = (iso) => new Date(iso);

test("the last day counts to its end in hotel time, not UTC", () => {
  const offer = { isActive: true, validFrom: at("2026-10-08T00:00:00Z"), validTo: at("2026-10-23T00:00:00Z") };
  // 23 Oct 23:30 in Lahore is 18:30 UTC the same day: still active.
  assert.equal(offers.statusOf(offer, at("2026-10-23T18:30:00Z"), TZ), "active");
  // 05:00 Lahore on 23 Oct is midnight UTC: the old UTC rule ended the offer here.
  assert.equal(offers.statusOf(offer, at("2026-10-23T00:00:01Z"), TZ), "active");
  // 00:30 on 24 Oct in Lahore (19:30 UTC on the 23rd) is over.
  assert.equal(offers.statusOf(offer, at("2026-10-23T19:30:00Z"), TZ), "ended");
  assert.equal(offers.statusOf(offer, at("2026-10-07T12:00:00Z"), TZ), "scheduled");
});

test("an ended or disabled offer never shows to customers", () => {
  const menu = { offers: [
    { title: "rwt", isActive: true, validFrom: at("2026-10-08T00:00:00Z"), validTo: at("2026-10-23T00:00:00Z") },
    { title: "winter", isActive: true },
    { title: "off", isActive: false },
    { title: "future", isActive: true, validFrom: at("2027-01-01T00:00:00Z") },
    { title: "stopped", isActive: false, endedAt: at("2026-12-01T00:00:00Z") },
  ] };
  assert.deepEqual(offers.activeOffers(menu, at("2026-12-11T10:00:00Z"), TZ).map((offer) => offer.title), ["winter"]);
  assert.equal(offers.statusOf(menu.offers[2], at("2026-12-11T10:00:00Z"), TZ), "disabled");
  assert.equal(offers.statusOf(menu.offers[4], at("2026-12-11T10:00:00Z"), TZ), "ended");
});

test("percent, fixed off and fixed price change the total; text offers do not", () => {
  assert.equal(offers.applyOffer({ type: "percent", value: 15, title: "Winter" }, { unitPrice: 2285, guests: 7 }).total, 13595.75);
  assert.equal(offers.applyOffer({ type: "fixed_off", value: 200, appliesTo: "per_person" }, { unitPrice: 2000, guests: 5 }).total, 9000);
  assert.equal(offers.applyOffer({ type: "fixed_off", value: 500, appliesTo: "per_booking" }, { unitPrice: 2000, guests: 5 }).total, 9500);
  assert.equal(offers.applyOffer({ type: "fixed_price", value: 1500 }, { unitPrice: 2000, guests: 4 }).total, 6000);
  assert.equal(offers.applyOffer({ type: "fixed_off", value: 99999, appliesTo: "per_booking" }, { unitPrice: 100, guests: 2 }).total, 0);
  const text = offers.applyOffer({ type: "custom_text", value: 0 }, { unitPrice: 2000, guests: 3 });
  assert.equal(text.applied, false);
  assert.equal(text.total, 6000);
  assert.match(offers.applyOffer({ type: "percent", value: 15, title: "Winter" }, { unitPrice: 2285, guests: 7 }).breakdown, /7 × 2285, Winter −15%/);
});

test("limits are checked: guests, weekday, total uses and uses per customer", () => {
  const base = { isActive: true, minGuests: 4, maxRedemptions: 10, perCustomerLimit: 1, days: [1, 2, 3, 4, 5] };
  const monday = at("2026-12-14T07:00:00Z");
  assert.equal(offers.unusableReason(base, { guests: 5, now: monday, timeZone: TZ }), null);
  assert.equal(offers.unusableReason(base, { guests: 2, now: monday, timeZone: TZ }), "OFFER_MIN_GUESTS");
  assert.equal(offers.unusableReason(base, { guests: 5, now: at("2026-12-13T07:00:00Z"), timeZone: TZ }), "OFFER_WRONG_DAY");
  assert.equal(offers.unusableReason({ ...base, redemptions: 10 }, { guests: 5, now: monday, timeZone: TZ }), "OFFER_LIMIT_REACHED");
  assert.equal(offers.unusableReason(base, { guests: 5, now: monday, timeZone: TZ, customerRedemptions: 1 }), "OFFER_CUSTOMER_LIMIT");
  assert.equal(offers.unusableReason({ ...base, isActive: false }, { guests: 5, now: monday, timeZone: TZ }), "OFFER_NOT_ACTIVE");
});

test("the price check expects the offer price, and a plain booking still expects the menu price", () => {
  const menu = { price: 2285 };
  const offer = { type: "percent", value: 15, title: "Winter", _id: "o1" };
  const withOffer = checkBookingPrice({ menu, numberOfPersons: 7, childPolicySnapshot: null, receivedTotal: 13595.75, offer });
  assert.equal(withOffer.status, "match");
  assert.equal(withOffer.offerDiscount, 2399.25);
  assert.equal(checkBookingPrice({ menu, numberOfPersons: 7, childPolicySnapshot: null, receivedTotal: 15995 }).status, "match");
  assert.equal(checkBookingPrice({ menu, numberOfPersons: 7, childPolicySnapshot: null, receivedTotal: 15995, offer }).status, "mismatch");
});

test("an offer is found by id, or by exact title among active offers only", () => {
  const menu = { offers: [
    { _id: "a", title: "Winter", isActive: true },
    { _id: "b", title: "Old", isActive: true, validTo: at("2026-01-01T00:00:00Z") },
  ] };
  assert.equal(offers.findOffer(menu, { offerApplied: "winter" }, at("2026-12-11T00:00:00Z"), TZ)._id, "a");
  assert.equal(offers.findOffer(menu, { offerApplied: "Old" }, at("2026-12-11T00:00:00Z"), TZ), null);
  assert.equal(offers.findOffer(menu, { offerId: "b" }, at("2026-12-11T00:00:00Z"), TZ)._id, "b");
});

test("staff input is validated and unknown fields are ignored", () => {
  assert.equal(offers.cleanOfferInput({ type: "magic" }).error, "Offer type is not valid");
  assert.match(offers.cleanOfferInput({ type: "percent", value: 150 }).error, /cannot be more than/);
  assert.match(offers.cleanOfferInput({ minGuests: -1 }).error, /zero or more/);
  assert.match(offers.cleanOfferInput({ days: [9] }).error, /0 \(Sunday\) to 6/);
  const ok = offers.cleanOfferInput({ type: "fixed_off", value: "200", appliesTo: "per_booking", redemptions: 999, endedAt: "x" });
  assert.deepEqual(ok.value, { type: "fixed_off", appliesTo: "per_booking", value: 200 });
});

test("the offer schema defaults keep old offers as text only", () => {
  const menu = new Menu({ restaurantId: "h", category: "Hi-Tea", offers: [{ title: "old" }] });
  const offer = menu.offers[0];
  assert.equal(offer.type, "custom_text");
  assert.equal(offer.redemptions, 0);
  assert.equal(offers.applyOffer(offer, { unitPrice: 100, guests: 2 }).applied, false);
});

test("offers ending within a day are listed for the staff notice", () => {
  const list = [
    { _id: "1", isActive: true, validTo: at("2026-12-12T10:00:00Z") },
    { _id: "2", isActive: true, validTo: at("2026-12-30T10:00:00Z") },
    { _id: "3", isActive: true },
  ];
  assert.deepEqual(offers.endingSoon(list, at("2026-12-11T10:00:00Z"), TZ).map((offer) => offer._id), ["1"]);
});

test("an offer whose last day has passed is marked ended, and staff hear a day before one ends", async () => {
  const { runOfferLifecycle } = require("../services/offerLifecycle");
  const DashboardNotification = require("../models/DashboardNotification");
  const created = [];
  const originalFind = DashboardNotification.findOne;
  const originalCreate = DashboardNotification.create;
  DashboardNotification.findOne = async () => null;
  DashboardNotification.create = async (data) => { created.push(data); return { toObject: () => data }; };
  const menus = [{
    _id: "m1", restaurantId: "h", category: "Hi-Tea", offers: [
      { _id: "o1", title: "Gone", isActive: true, validTo: at("2026-10-23T00:00:00Z") },
      { _id: "o2", title: "Ends today", isActive: true, validTo: at("2026-12-11T00:00:00Z") },
      { _id: "o3", title: "Long run", isActive: true, validTo: at("2027-03-01T00:00:00Z") },
      { _id: "o4", title: "Already filed", isActive: false, endedAt: at("2026-11-01T00:00:00Z") },
    ],
  }];
  let writes = null;
  try {
    const result = await runOfferLifecycle({ now: at("2026-12-11T10:00:00Z"), load: async () => menus, save: async (list) => { writes = list; } });
    assert.deepEqual(result.ended, ["o1"]);
    assert.deepEqual(result.ending, ["o2"]);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].updateOne.update.$set["offers.$.isActive"], false);
    assert.ok(writes[0].updateOne.update.$set["offers.$.endedAt"]);
    assert.deepEqual(created.map((item) => item.type).sort(), ["offer_ended", "offer_ending"]);
    assert.deepEqual(created.map((item) => item.sourceKey).sort(), ["offer-ended:o1", "offer-ending:o2"]);
  } finally {
    DashboardNotification.findOne = originalFind;
    DashboardNotification.create = originalCreate;
  }
});

test("an offer is found by code or by a title typed with different spacing and capitals", () => {
  const menu = { offers: [{ _id: "a", title: "Winter Special!", code: "WINTER15", isActive: true }] };
  const now = at("2026-12-11T00:00:00Z");
  assert.equal(offers.findOffer(menu, { offerCode: "winter15" }, now, TZ)._id, "a");
  assert.equal(offers.findOffer(menu, { offerApplied: "winter  special" }, now, TZ)._id, "a");
  assert.equal(offers.findOffer(menu, { offerApplied: "WINTER15" }, now, TZ)._id, "a");
  assert.equal(offers.findOffer(menu, { offerApplied: "winter" }, now, TZ), null, "half a title must not pick an offer");
  assert.match(offers.cleanOfferInput({ code: "BAD%CODE" }).error, /letters, numbers/);
  assert.deepEqual(offers.cleanOfferInput({ code: " winter15 " }).value, { code: "winter15" });
});
