const test = require("node:test");
const assert = require("node:assert/strict");

const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const proof = require("../services/paymentProofService");

const settings = { aiEnabled: true, model: "vision-model", amountTolerance: 1, minConfidence: 0.7, maxImageMb: 5, dateGraceDays: 1 };
const payment = { kind: "payment", isPayment: true, confidence: 0.95, amount: 5000, currency: "PKR", date: "2026-12-10", time: "14:05", transactionId: "TX123", senderName: "Ali", receiverName: "Hotel d GATES Pvt Ltd", receiverAccountLast4: "4417", bank: "Meezan" };
const asJson = (data) => `Here you go:\n${JSON.stringify(data)}\nThanks`;

test("the model's answer is read even when it adds words around the JSON", () => {
  const reading = proof.parseExtraction(asJson(payment));
  assert.equal(reading.isPayment, true);
  assert.equal(reading.amount, 5000);
  assert.equal(reading.receiverAccountLast4, "4417");
  assert.equal(proof.parseExtraction("no json here"), null);
  assert.equal(proof.parseExtraction("{broken"), null);
  assert.equal(proof.parseExtraction(JSON.stringify({ isPayment: true, amount: "Rs 5,000", confidence: 7 })).confidence, 1);
});

test("a picture that is not a payment never becomes proof", () => {
  const hall = proof.parseExtraction(JSON.stringify({ kind: "place_photo", isPayment: false, confidence: 0.9 }));
  assert.equal(proof.decide(hall, settings), "not_payment");
  const id = proof.parseExtraction(JSON.stringify({ kind: "id_document", isPayment: false, confidence: 0.95 }));
  assert.equal(proof.decide(id, settings), "not_payment");
});

test("a clear payment is attached, a doubtful one is left to the older rule", () => {
  assert.equal(proof.decide(proof.parseExtraction(JSON.stringify(payment)), settings), "attach");
  assert.equal(proof.decide(proof.parseExtraction(JSON.stringify({ ...payment, confidence: 0.4 })), settings), "unsure");
  assert.equal(proof.decide(null, settings), "unsure");
});

test("with several open bookings the amount picks the right one", () => {
  const a = { _id: "a", advanceAmount: 3000 };
  const b = { _id: "b", advanceAmount: 5000 };
  const reading = proof.parseExtraction(JSON.stringify(payment));
  assert.equal(proof.pickBooking([a, b], reading, 1).booking._id, "b");
  const both = proof.pickBooking([a, { _id: "c", advanceAmount: 5000 }, b], reading, 1);
  assert.equal(both.ambiguous, true);
  assert.equal(proof.pickBooking([a], reading, 1).ambiguous, false);
  assert.equal(proof.pickBooking([], reading, 1).booking, null);
});

test("checks: amount, account, date", () => {
  const reading = proof.parseExtraction(JSON.stringify(payment));
  const booking = { advanceAmount: 5000, createdAt: new Date("2026-12-09T10:00:00Z") };
  const accounts = [{ accountTitle: "Hotel d GATES Pvt Ltd", accountNumber: "0101234567890", iban: "" }];
  const good = proof.runChecks({ extraction: reading, booking, accounts: [{ ...accounts[0], accountNumber: "0101234564417" }], settings, now: new Date("2026-12-11T00:00:00Z").getTime() });
  assert.deepEqual([good.amount, good.account, good.date], ["match", "match", "match"]);
  const wrong = proof.runChecks({ extraction: { ...reading, amount: 3000, receiverAccountLast4: "9999", receiverName: "Someone Else" }, booking, accounts: [{ accountTitle: "Hotel d GATES Pvt Ltd", accountNumber: "0101234564417" }], settings, now: new Date("2026-12-11T00:00:00Z").getTime() });
  assert.deepEqual([wrong.amount, wrong.account], ["mismatch", "mismatch"]);
  const old = proof.runChecks({ extraction: { ...reading, date: "2026-11-01" }, booking, accounts: [], settings, now: new Date("2026-12-11T00:00:00Z").getTime() });
  assert.equal(old.date, "mismatch");
  assert.equal(old.account, "unknown");
  const unreadable = proof.runChecks({ extraction: { ...reading, amount: null, date: "", receiverAccountLast4: "", receiverName: "" }, booking, accounts, settings });
  assert.deepEqual([unreadable.amount, unreadable.date, unreadable.account], ["unknown", "unknown", "unknown"]);
});

test("a proof sent ten days after the booking is still accepted when its date is after the booking", () => {
  const reading = proof.parseExtraction(JSON.stringify({ ...payment, date: "2026-12-19" }));
  const booking = { advanceAmount: 5000, createdAt: new Date("2026-12-09T10:00:00Z") };
  const checks = proof.runChecks({ extraction: reading, booking, accounts: [], settings, now: new Date("2026-12-19T12:00:00Z").getTime() });
  assert.equal(checks.date, "match");
});

test("a reused receipt is flagged by picture or by transaction id", async () => {
  let seen;
  Booking.findOne = (filter) => ({ select: () => ({ lean: async () => { seen = filter; return null; } }) });
  WeddingBooking.findOne = () => ({ select: () => ({ lean: async () => ({ _id: "w1" }) }) });
  assert.equal(await proof.findDuplicate({ restaurantId: "h", hash: "abc", transactionId: "TX1", excludeId: "x" }), true);
  assert.equal(seen.$or.length, 2);
  assert.deepEqual(seen._id, { $ne: "x" });
  WeddingBooking.findOne = () => ({ select: () => ({ lean: async () => null }) });
  assert.equal(await proof.findDuplicate({ restaurantId: "h", hash: "abc" }), false);
});

test("reading is skipped when AI is off, and falls back when it fails", async () => {
  const buffer = Buffer.from("image");
  assert.equal(await proof.readProof({ buffer, mime: "image/jpeg", settings: { ...settings, aiEnabled: false }, apiKey: "k", call: async () => { throw new Error("must not run"); } }), null);
  assert.equal(await proof.readProof({ buffer, mime: "image/jpeg", settings: { ...settings, model: "" }, apiKey: "k", call: async () => "{}" }), null);
  assert.equal(await proof.readProof({ buffer, mime: "image/jpeg", settings, apiKey: "k", call: async () => { throw new Error("down"); } }), null);
  const reading = await proof.readProof({ buffer, mime: "image/jpeg", settings, apiKey: "k", call: async () => JSON.stringify(payment) });
  assert.equal(reading.transactionId, "TX123");
});

test("the staff alert gets check lines, never fewer lines than before", () => {
  const record = proof.buildRecord({
    extraction: proof.parseExtraction(JSON.stringify(payment)),
    checks: { amount: "mismatch", account: "match", date: "unknown", due: 3000 },
    duplicate: true, hash: "h", decision: "attach", ambiguous: true,
  });
  assert.equal(record.needsReview, true);
  const lines = proof.alertLines(record).join("\n");
  assert.match(lines, /Amount on screenshot: Rs 5,000 - DOES NOT MATCH/);
  assert.match(lines, /already used on another booking/);
  assert.match(lines, /several open bookings/);
  assert.deepEqual(proof.alertLines(null), []);
});
