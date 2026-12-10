const test = require("node:test");
const assert = require("node:assert/strict");
const ProcessedMessage = require("../models/ProcessedMessage");
const { claimInboundMessage } = require("../services/inboundDedupe");

const seen = new Set();
ProcessedMessage.create = async ({ restaurantId, messageId }) => {
  const key = `${restaurantId}|${messageId}`;
  if (seen.has(key)) throw Object.assign(new Error("duplicate"), { code: 11000 });
  seen.add(key);
};

test("the first claim wins and a replay is reported as a duplicate", async () => {
  seen.clear();
  assert.deepEqual(await claimInboundMessage({ restaurantId: "r1", messageId: "wamid.A" }), { duplicate: false, tracked: true });
  assert.deepEqual(await claimInboundMessage({ restaurantId: "r1", messageId: "wamid.A" }), { duplicate: true, tracked: true });
});

test("the same id in another hotel is not a duplicate", async () => {
  seen.clear();
  await claimInboundMessage({ restaurantId: "r1", messageId: "wamid.A" });
  assert.equal((await claimInboundMessage({ restaurantId: "r2", messageId: "wamid.A" })).duplicate, false);
});

test("a message without an id is never blocked", async () => {
  assert.deepEqual(await claimInboundMessage({ restaurantId: "r1", messageId: "" }), { duplicate: false, tracked: false });
});

test("other database errors are not hidden", async () => {
  ProcessedMessage.create = async () => { throw new Error("db down"); };
  await assert.rejects(() => claimInboundMessage({ restaurantId: "r1", messageId: "x" }), /db down/);
});
