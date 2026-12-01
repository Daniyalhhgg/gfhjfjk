const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  getLegacyServerFallbackNumber,
  normalizeWhatsappAlertNumbers,
} = require("../services/supportSettings");
const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));

test("normalizes alert-specific WhatsApp numbers and accepts formatted country codes", () => {
  assert.deepEqual(normalizeWhatsappAlertNumbers({
    payment_alert: "+92 300-1234567",
    human_request: "923111234567",
    booking_issue: "",
  }), {
    value: {
      payment_alert: "923001234567",
      human_request: "923111234567",
      booking_issue: "",
    },
  });
});

test("rejects malformed or incomplete WhatsApp alert number settings", () => {
  assert.match(normalizeWhatsappAlertNumbers(null).error, /object/);
  assert.match(normalizeWhatsappAlertNumbers({
    payment_alert: "123",
    human_request: "",
    booking_issue: "",
  }).error, /7 and 15 digits/);
  assert.match(normalizeWhatsappAlertNumbers({
    payment_alert: "",
    human_request: null,
    booking_issue: "",
  }).error, /each alert type/);
});

test("formats the legacy server fallback only when a valid number is configured", () => {
  assert.equal(getLegacyServerFallbackNumber("+92 300-1234567"), "+923001234567");
  assert.equal(getLegacyServerFallbackNumber(""), "");
  assert.equal(getLegacyServerFallbackNumber("123"), "");
});

test("the workflow uses CRM and server-configured alert numbers without a hardcoded recipient", () => {
  const alertNode = workflow.nodes.find((node) => node.name === "Alert CS team on WhatsApp");
  const recipient = alertNode.parameters.recipientPhoneNumber;

  assert.match(recipient, /humanRequestWhatsappNumber/);
  assert.match(recipient, /legacyServerFallbackNumber/);
  assert.doesNotMatch(recipient, /firstEscalationPhone|923278140188/);
});
