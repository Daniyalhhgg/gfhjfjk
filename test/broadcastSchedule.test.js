const test = require("node:test");
const assert = require("node:assert/strict");
const { computeNextBroadcastRun, validateBroadcastSchedule } = require("../utils/serverBroadcastSchedule");

test("validates and schedules one-time broadcasts in the future", () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const schedule = validateBroadcastSchedule({ repeat: "once", at: "2026-01-01T01:00:00.000Z" }, now);
  assert.equal(schedule.nextRunAt.toISOString(), "2026-01-01T01:00:00.000Z");
  assert.throws(() => validateBroadcastSchedule({ repeat: "once", at: now }, now), /future/);
});

test("computes daily and weekly recurrence in Pakistan time", () => {
  const now = new Date("2026-01-01T05:30:00.000Z"); // 10:30 in Pakistan
  assert.equal(
    computeNextBroadcastRun({ repeat: "daily", time: "10:00" }, now).toISOString(),
    "2026-01-02T05:00:00.000Z",
  );
  assert.equal(
    computeNextBroadcastRun({ repeat: "weekly", time: "10:00", weekday: 4 }, now).toISOString(),
    "2026-01-08T05:00:00.000Z",
  );
});

test("keeps a monthly run later today and skips to next month after its time", () => {
  const laterToday = new Date("2026-01-10T04:00:00.000Z"); // 09:00 in Pakistan
  assert.equal(
    computeNextBroadcastRun({ repeat: "monthly", monthDay: 10, time: "11:00" }, laterToday).toISOString(),
    "2026-01-10T06:00:00.000Z",
  );
  assert.equal(
    computeNextBroadcastRun({ repeat: "monthly", monthDay: 10, time: "10:00" }, new Date("2026-01-10T05:30:00.000Z")).toISOString(),
    "2026-02-10T05:00:00.000Z",
  );
});

test("advances hourly schedules across midnight and rejects invalid intervals", () => {
  const now = new Date("2026-01-01T18:50:00.000Z"); // 23:50 in Pakistan
  assert.equal(
    computeNextBroadcastRun({ repeat: "hourly", minute: 0 }, now).toISOString(),
    "2026-01-01T19:00:00.000Z",
  );
  assert.throws(() => validateBroadcastSchedule({ repeat: "hourly", minute: 12 }, now), /minute/);
});
