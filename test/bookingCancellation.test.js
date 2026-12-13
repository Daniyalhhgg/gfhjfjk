const test = require("node:test");
const assert = require("node:assert/strict");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const messageTemplates = require("../services/messageTemplates");
const { buildCustomerCancellationMessage } = require("../services/bookingCancellation");
const { DEFAULT_TEMPLATES } = require("../seeds/messageTemplateSeed");

// The texts live in the message templates now, so the test reads them from the same place the server does.
test.beforeEach(() => {
  MessageTemplate.find = () => ({ lean: async () => [] });
  Setting.findOne = () => ({ select: () => ({ lean: async () => null }), lean: async () => null });
  messageTemplates.clearTemplateCache();
});
test.afterEach(() => messageTemplates.clearTemplateCache());

test("cancellation message includes the staff reason in the customer's language", async () => {
  assert.equal(
    await buildCustomerCancellationMessage("roman", "Payment could not be verified."),
    "Aapki booking cancel kar di gayi hai. Wajah: Payment could not be verified.",
  );
  assert.equal(
    await buildCustomerCancellationMessage("ur", "ادائیگی کی تصدیق نہیں ہو سکی۔"),
    "آپ کی بکنگ منسوخ کر دی گئی ہے۔ وجہ: ادائیگی کی تصدیق نہیں ہو سکی۔",
  );
  assert.equal(
    await buildCustomerCancellationMessage("en", "Payment could not be verified."),
    "Your booking has been cancelled. Reason: Payment could not be verified.",
  );
});

test("staff can change the cancellation wording, and the deadline message exists in three languages", () => {
  const cancel = DEFAULT_TEMPLATES.find((item) => item.key === "booking_cancelled_customer");
  const deadline = DEFAULT_TEMPLATES.find((item) => item.key === "booking_cancelled_deadline");
  for (const template of [cancel, deadline]) {
    assert.ok(template);
    for (const language of ["en", "roman", "ur"]) assert.ok(template.texts[language].trim(), `${template.key} ${language}`);
  }
  assert.deepEqual(cancel.placeholders, ["REASON"]);
});
