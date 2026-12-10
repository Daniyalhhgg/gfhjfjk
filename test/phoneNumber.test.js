const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeWhatsAppPhone } = require("../utils/phoneNumber");

test("normalizes Pakistani local phone numbers to WhatsApp country-code format", () => {
  assert.equal(normalizeWhatsAppPhone("0300-1234567"), "923001234567");
  assert.equal(normalizeWhatsAppPhone("3001234567"), "923001234567");
});

test("removes the international 00 prefix and punctuation", () => {
  assert.equal(normalizeWhatsAppPhone("0092 300 1234567"), "923001234567");
  assert.equal(normalizeWhatsAppPhone("+92 300 1234567"), "923001234567");
});

test("preserves other international country codes", () => {
  assert.equal(normalizeWhatsAppPhone("+1 (415) 555-0100"), "14155550100");
});