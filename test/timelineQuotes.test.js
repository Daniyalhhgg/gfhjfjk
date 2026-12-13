const test = require("node:test");
const assert = require("node:assert/strict");
const timeline = require("../services/customerTimeline");

test("a booking draft that was quoted shows as a quote; a draft still being filled does not", () => {
  const quoted = timeline.fromDraft({ status: "quoted", category: "Hi-Tea", date: "2026-12-20", quote: { total: 15995 }, updatedAt: new Date("2026-12-10T10:00:00Z") });
  assert.equal(quoted.length, 1);
  assert.equal(quoted[0].type, "quote");
  assert.match(quoted[0].summary, /Hi-Tea 2026-12-20: total 15995/);
  assert.deepEqual(timeline.fromDraft({ status: "collecting", quote: null, updatedAt: new Date() }), []);
});

test("an event booking shows its inquiry and its quotation as separate lines", () => {
  const lines = timeline.fromEventBooking({
    _id: "w1", bookingType: "wedding", stage: "proposal", createdAt: new Date("2026-12-01T10:00:00Z"),
    stageHistory: [{ stage: "inquiry", changedAt: new Date("2026-12-01T10:00:00Z") }, { stage: "proposal", changedAt: new Date("2026-12-03T10:00:00Z") }],
    quotation: { total: 450000, guests: 150 }, answers: { weddingDate: "2027-02-14" },
  });
  assert.deepEqual(lines.map((line) => line.type).sort(), ["booking", "inquiry", "quote"]);
  assert.equal(lines.find((line) => line.type === "quote").meta.total, 450000);
  assert.ok(timeline.TYPES.includes("inquiry") && timeline.TYPES.includes("quote"));
});

test("an event booking with no quotation total has no quote line", () => {
  const lines = timeline.fromEventBooking({ _id: "w2", bookingType: "corporate", stage: "inquiry", createdAt: new Date(), stageHistory: [{ stage: "inquiry", changedAt: new Date() }], quotation: { total: 0 } });
  assert.deepEqual(lines.map((line) => line.type).sort(), ["booking", "inquiry"]);
});
