const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { evaluateReply, replyGuardData, replyLanguageMismatch } = require("../services/replyGuard");
const { guardBlock, workflowPath, NODE_NAME } = require("../scripts/build-reply-guard");

const base = { hasRecord: true, anyConfirmed: false, anyPaymentVerified: false, proofOnFile: false, retryAvailable: false };
const run = (text, facts = {}, language = "en", recentBotReplies = []) => evaluateReply({ text, language, facts: { ...base, ...facts }, recentBotReplies });

// ---- a false claim is replaced ------------------------------------------------------------------------------------
const falseClaims = [
  ["paid, English", "Your payment has been received. Thank you!", {}, "needProof", "payment_not_verified"],
  ["paid, Roman Urdu", "Aap ki advance payment mil gayi hai.", {}, "needProof", "payment_not_verified"],
  ["paid, Urdu", "آپ کی ادائیگی مل گئی ہے۔", {}, "needProof", "payment_not_verified"],
  ["confirmed, English", "Your booking is confirmed for Saturday.", {}, "pending", "booking_pending"],
  ["confirmed, Roman Urdu", "Aap ki booking confirm ho gayi hai.", {}, "pending", "booking_pending"],
  ["confirmed, Urdu", "آپ کی بکنگ کنفرم ہو گئی ہے۔", {}, "pending", "booking_pending"],
  ["saved without a record", "Your booking has been saved successfully.", { hasRecord: false }, "noRecord", "booking_not_saved"],
  ["saved without a record, retry possible", "Your booking has been created.", { hasRecord: false, retryAvailable: true }, "notSavedRetry", "booking_not_saved"],
  ["payment details never sent", "The payment details have been sent to you.", {}, "paymentDetailsPending", "payment_details_not_sent"],
  ["no proof said while a proof is on file", "We have not received your payment screenshot yet.", { proofOnFile: true }, "proofReceived", "proof_on_file"],
  ["paid claim while a proof is on file", "Your advance payment is verified.", { proofOnFile: true }, "proofReceived", "proof_received"],
];
for (const [name, text, facts, kind, reason] of falseClaims) {
  test(`guard replaces a false claim: ${name}`, () => {
    const result = run(text, facts, name.includes("Urdu") && !name.includes("Roman") ? "ur" : name.includes("Roman") ? "roman" : "en");
    assert.equal(result.guarded, true);
    assert.equal(result.reason, reason);
    const language = name.includes("Roman") ? "roman" : name.includes("Urdu") ? "ur" : "en";
    assert.equal(result.reply, replyGuardData.messages[kind][language]);
  });
}

// ---- a true claim, a question or a promise is left alone ----------------------------------------------------------
const allowed = [
  ["payment really verified", "Your payment has been received.", { anyPaymentVerified: true }],
  ["booking really confirmed", "Your booking is confirmed.", { anyConfirmed: true }],
  ["saved with a record", "Your booking has been saved.", {}],
  ["a question about payment", "Has your payment been received?", {}],
  ["a promise about the future", "Your booking will be confirmed once the payment is verified.", {}],
  ["a condition", "If the payment is received we confirm your booking.", {}],
  ["no proof said and none on file", "We have not received your payment screenshot yet.", {}],
  ["payment details really sent", "The payment details have been sent to you.", {}, ["Bank: Test Bank, IBAN: 123"]],
  ["ordinary answer", "Hi-Tea is Rs 2,285 per person and runs from 4 to 6 PM.", {}],
  ["empty text", "", {}],
];
for (const [name, text, facts, recent] of allowed) {
  test(`guard leaves it alone: ${name}`, () => {
    assert.equal(run(text, facts, "en", recent || []).guarded, false);
  });
}

test("a missing translation falls back to English", () => {
  assert.equal(run("Your payment has been received.", {}, "fr").reply, replyGuardData.messages.needProof.en);
});

test("the Roman Urdu 'not saved' text is plain words (no pattern text)", () => {
  for (const message of Object.values(replyGuardData.messages.noRecord)) assert.doesNotMatch(message, /\(\?:|\|log/);
});

test("every guard message exists in the three languages", () => {
  for (const [kind, texts] of Object.entries(replyGuardData.messages)) {
    for (const language of ["en", "roman", "ur"]) assert.ok(String(texts[language] || "").trim(), `${kind} ${language}`);
  }
});

test("the workflow node holds the same guard code", () => {
  const workflow = JSON.parse(fs.readFileSync(workflowPath, "utf8"));
  const code = workflow.nodes.find((node) => node.name === NODE_NAME).parameters.jsCode;
  assert.ok(code.includes(guardBlock()), "Run: node scripts/build-reply-guard.js");
});

test("a reply in another language than the customer's is reported", () => {
  const roman = "Aap ka bohat shukriya, hum aap ki booking ke liye zaroor madad karenge.";
  assert.equal(replyLanguageMismatch(roman, "en"), "roman");
  assert.equal(replyLanguageMismatch(roman, "roman"), null);
  assert.equal(replyLanguageMismatch("7 PM, 4 guests, Rs 2,285", "roman"), null, "text with no clear language is not a mismatch");
});
