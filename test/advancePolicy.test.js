const test = require("node:test");
const assert = require("node:assert/strict");
const Setting = require("../models/Setting");
const {
  getAdvancePercent,
  fallbackAdvancePercent,
  policyForCategory,
} = require("../services/bookingPaymentPolicy");

const withSaved = (policy) => {
  const original = Setting.findOne;
  Setting.findOne = () => ({ select: () => ({ lean: async () => (policy ? { bookingPaymentPolicy: policy } : null) }) });
  return () => { Setting.findOne = original; };
};

test("the advance default is one value and can be changed from the environment", () => {
  const before = process.env.DEFAULT_ADVANCE_PERCENT;
  delete process.env.DEFAULT_ADVANCE_PERCENT;
  assert.equal(fallbackAdvancePercent(), 20);
  process.env.DEFAULT_ADVANCE_PERCENT = "30";
  assert.equal(fallbackAdvancePercent(), 30);
  process.env.DEFAULT_ADVANCE_PERCENT = "0";
  assert.equal(fallbackAdvancePercent(), 0);
  process.env.DEFAULT_ADVANCE_PERCENT = "not a number";
  assert.equal(fallbackAdvancePercent(), 20);
  if (before === undefined) delete process.env.DEFAULT_ADVANCE_PERCENT; else process.env.DEFAULT_ADVANCE_PERCENT = before;
});

test("a saved policy percentage wins, including zero", async () => {
  let restore = withSaved({ advancePercent: 30, disabledCategories: [] });
  assert.equal(await getAdvancePercent("hotel", "Dinner Buffet"), 30);
  restore();
  restore = withSaved({ advancePercent: 0, disabledCategories: [] });
  assert.equal(await getAdvancePercent("hotel", "Dinner Buffet"), 0);
  restore();
});

test("without a saved policy the default applies", async () => {
  const restore = withSaved(null);
  assert.equal(await getAdvancePercent("hotel", "Dinner Buffet"), fallbackAdvancePercent());
  restore();
});

test("a category with the policy switched off keeps the default advance and no deadline action", () => {
  const policy = { advancePercent: 30, deadlineAction: "auto_cancel", disabledCategories: ["Hi-Tea Buffet"] };
  const result = policyForCategory(policy, "Hi-Tea Buffet");
  assert.equal(result.advancePercent, fallbackAdvancePercent());
  assert.equal(result.deadlineAction, "no_action");
  assert.equal(policyForCategory(policy, "Dinner Buffet").advancePercent, 30);
});
