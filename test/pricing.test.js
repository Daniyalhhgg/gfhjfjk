const test = require("node:test");
const assert = require("node:assert/strict");
const { checkBookingPrice, billableGuests } = require("../services/pricing");

const menu = { price: 2500 };

test("free children are not charged", () => {
  assert.equal(billableGuests(10, { enabled: true, freeChildren: 2 }), 8);
  assert.equal(billableGuests(10, { enabled: false, freeChildren: 2 }), 10);
  assert.equal(billableGuests(0, null), null);
});

test("a total equal to price times paying guests matches, with and without the child policy", () => {
  assert.equal(checkBookingPrice({ menu, numberOfPersons: 4, childPolicySnapshot: null, receivedTotal: 10000 }).status, "match");
  const withChildren = checkBookingPrice({ menu, numberOfPersons: 4, childPolicySnapshot: { enabled: true, freeChildren: 1 }, receivedTotal: 7500 });
  assert.equal(withChildren.status, "match");
  assert.equal(withChildren.expected, 7500);
});

test("a wrong total is a mismatch with the difference shown", () => {
  const result = checkBookingPrice({ menu, numberOfPersons: 4, childPolicySnapshot: null, receivedTotal: 12000 });
  assert.equal(result.status, "mismatch");
  assert.equal(result.difference, 2000);
});

test("a difference within the tolerance is ignored", () => {
  assert.equal(checkBookingPrice({ menu, numberOfPersons: 4, childPolicySnapshot: null, receivedTotal: 10000.5 }).status, "match");
});

test("a menu without a per-person price is not checked", () => {
  assert.equal(checkBookingPrice({ menu: { price: 0 }, numberOfPersons: 4, childPolicySnapshot: null, receivedTotal: 500 }).status, "not_checked");
  assert.equal(checkBookingPrice({ menu: null, numberOfPersons: 4, childPolicySnapshot: null, receivedTotal: 500 }).status, "not_checked");
});
