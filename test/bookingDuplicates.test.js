const test = require("node:test");
const assert = require("node:assert/strict");
const { findSameOpenBooking, DUPLICATE_WINDOW_MS, OPEN_STATUSES } = require("../services/bookingDuplicates");

const payload = {
  restaurantId: "restaurant-1", customerPhone: "923001234567", bookingCategory: "Wedding Package",
  bookingDate: "2026-12-17", bookingTime: "1:00 PM", numberOfPersons: 100,
};

// A model stand-in that records the query and answers like Mongoose (findOne(...).sort(...)).
const fakeModel = (answer) => {
  const seen = {};
  return { seen, findOne: (query) => { seen.query = query; return { sort: async (order) => { seen.sort = order; return answer; } }; } };
};

test("a second confirmation of the same booking finds the open booking already saved", async () => {
  const existing = { _id: "first", status: "pending" };
  const model = fakeModel(existing);
  const now = Date.parse("2026-12-15T16:41:00Z");
  assert.equal(await findSameOpenBooking(payload, { model, now }), existing);
  const { query } = model.seen;
  for (const key of Object.keys(payload)) assert.equal(query[key], payload[key], key);
  assert.deepEqual(query.status, { $in: OPEN_STATUSES });
  assert.deepEqual(OPEN_STATUSES, ["pending", "pending_payment_verification"]);
  assert.equal(query.createdAt.$gte.getTime(), now - DUPLICATE_WINDOW_MS);
  assert.deepEqual(model.seen.sort, { createdAt: -1 });
});

test("without such a booking a new one may be saved", async () => {
  assert.equal(await findSameOpenBooking(payload, { model: fakeModel(null) }), null);
});
