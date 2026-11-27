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

test("explains unreadable pictures and only offers a currently available customer service team", () => {
  assert.equal(
    mediaUnreadableReply("roman", "image", true),
    "Sir, maazrat, main yahan tasveer dekh ya parh nahi sakta. Agar aap chahein to main aapko customer service se connect kar sakta hoon; woh aapki madad kar sakte hain.",
  );
  assert.match(mediaUnreadableReply("ur", "image", true), /تصویر دیکھ یا پڑھ نہیں سکتا/);
  assert.match(mediaUnreadableReply("en", "image", true), /can't view or read this picture/);
  assert.match(mediaUnreadableReply("roman", "image", false), /Customer service is waqt available nahi hai/);
  assert.doesNotMatch(mediaUnreadableReply("roman", "image", false), /connect kar sakta hoon/);
});
