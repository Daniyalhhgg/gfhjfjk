// P10.6: phone numbers never reach the server log in full; passwords and tokens stay hidden.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createLogger } = require("../utils/logger");

// A logger with the same settings that writes into memory.
const capture = (callback) => {
  const lines = [];
  const logger = createLogger({ write: (line) => { lines.push(line); } });
  logger.level = "debug";
  callback(logger);
  return lines.join("");
};

test("a phone number in the message text keeps only its last four digits", () => {
  const out = capture((logger) => logger.info("Booking saved for 923001234567 (+92 300-123 4567), amount 15995"));
  assert.equal(out.includes("923001234567"), false);
  assert.equal(out.includes("300-123"), false);
  assert.match(out, /\*\*\*4567/);
  assert.match(out, /amount 15995/, "short numbers such as amounts stay");
});

test("phone fields in a logged object are masked; passwords and tokens are hidden", () => {
  const out = capture((logger) => logger.warn({ customerPhone: "923001234567", booking: { phone: "03001234567" }, password: "secret123", token: "abc" }));
  assert.equal(out.includes("923001234567"), false);
  assert.equal(out.includes("03001234567"), false);
  assert.equal(out.includes("secret123"), false);
  assert.match(out, /"customerPhone":"\*\*\*4567"/);
  assert.match(out, /"password":"\[hidden\]"/);
});

test("console-style arguments are masked too", () => {
  const out = capture((logger) => logger.error("WhatsApp send failed for", "923001234567", new Error("boom")));
  assert.equal(out.includes("923001234567"), false);
  assert.match(out, /boom/);
});
