const test = require("node:test");
const assert = require("node:assert/strict");
const { isRecentPaymentProofRequest, mediaUnreadableReply } = require("../services/whatsappMediaIntent");

const now = Date.parse("2026-11-27T16:00:00.000Z");

test("recognizes an explicit recent request for a payment screenshot", () => {
  assert.equal(
    isRecentPaymentProofRequest(
      "After payment, send the screenshot on this WhatsApp chat.",
      new Date(now - 60_000),
      now,
    ),
    true,
  );
  assert.equal(
    isRecentPaymentProofRequest(
      "Aap payment ka screenshot bhej dein.",
      new Date(now - 60_000),
      now,
    ),
    true,
  );
});

test("recognizes the booking confirmation's implicit request to send payment proof", () => {
  assert.equal(
    isRecentPaymentProofRequest(
      "Aapki booking request pending hai. Advance 10% yani Rs 3,024 hai. Payment screenshot milne aur verify hone ke baad booking confirm hogi.",
      new Date(now - 60_000),
      now,
    ),
    true,
  );
  assert.equal(
    isRecentPaymentProofRequest(
      "Your payment screenshot has been received. Our team is verifying it.",
      new Date(now - 60_000),
      now,
    ),
    false,
  );
  assert.equal(
    isRecentPaymentProofRequest(
      "Your payment proof was received and your booking is confirmed.",
      new Date(now - 60_000),
      now,
    ),
    false,
  );
  assert.equal(
    isRecentPaymentProofRequest(
      "آپ کی بکنگ کی درخواست موصول ہو گئی ہے اور ابھی زیرِ التوا ہے۔ ادائیگی کا ثبوت موصول ہونے اور تصدیق کے بعد بکنگ کنفرم ہوگی۔",
      new Date(now - 60_000),
      now,
    ),
    true,
  );
});

test("does not treat unrelated, stale, or future bot messages as proof requests", () => {
  assert.equal(isRecentPaymentProofRequest("What date would you like to book?", new Date(now - 60_000), now), false);
  assert.equal(
    isRecentPaymentProofRequest("Please send the payment screenshot.", new Date(now - 8 * 24 * 60 * 60 * 1000), now),
    false,
  );
  assert.equal(
    isRecentPaymentProofRequest("Please send the payment screenshot.", new Date(now + 60_000), now),
    false,
  );
});

test("explains unreadable pictures and only offers a currently available customer service team", async () => {
  const messageTemplates = require("../services/messageTemplates");
  const MessageTemplate = require("../models/MessageTemplate");
  const { DEFAULT_TEMPLATES } = require("../seeds/messageTemplateSeed");
  MessageTemplate.find = () => ({ lean: async () => [] });
  messageTemplates.clearTemplateCache();
  const byKey = (key) => DEFAULT_TEMPLATES.find((item) => item.key === key);
  for (const key of ["media_unreadable_image_support", "media_unreadable_image_no_support", "media_unreadable_file_support", "media_unreadable_file_no_support", "media_saved_for_team"]) {
    const template = byKey(key);
    assert.ok(template, key);
    for (const language of ["en", "roman", "ur"]) assert.ok(template.texts[language].trim(), `${key} ${language}`);
  }
  assert.match(byKey("media_unreadable_image_support").texts.roman, /tasveer dekh ya parh nahi sakta/);
  assert.match(byKey("media_unreadable_image_support").texts.en, /can't view or read this picture/);
  assert.match(byKey("media_unreadable_image_no_support").texts.roman, /Customer service is waqt available nahi hai/);
  assert.doesNotMatch(byKey("media_unreadable_image_no_support").texts.roman, /connect kar sakta hoon/);
  assert.equal(typeof mediaUnreadableReply, "function");
  messageTemplates.clearTemplateCache();
});
