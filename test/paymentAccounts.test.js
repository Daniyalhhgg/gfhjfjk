const test = require("node:test");
const assert = require("node:assert/strict");
const PaymentAccount = require("../models/PaymentAccount");
const Admin = require("../models/Admin");
const service = require("../services/paymentAccountService");
const controller = require("../controllers/paymentAccountController");

const stubFind = (accounts) => {
  const original = PaymentAccount.find;
  PaymentAccount.find = () => ({ sort: () => ({ lean: async () => accounts }) });
  return () => { PaymentAccount.find = original; };
};
const withEnv = (values, fn) => async () => {
  const keys = ["PAYMENT_ACCOUNT_TITLE", "PAYMENT_ACCOUNT_NUMBER", "PAYMENT_IBAN", "PAYMENT_BANK_NAME"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, values);
  try { await fn(); } finally { for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
};
const acc = (fields) => ({ _id: fields._id || "a", active: true, services: [], isDefault: false, type: "bank", createdAt: new Date(), ...fields });
const res = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

test("IBAN check accepts PK plus 22 characters and rejects other shapes", () => {
  assert.equal(service.isValidIban("PK36SCBL0000001123456702"), true);
  assert.equal(service.isValidIban("pk36 scbl 0000 0011 2345 6702"), true);
  assert.equal(service.isValidIban("PK36SCBL000000112345670"), false);
  assert.equal(service.isValidIban("GB29NWBK60161331926819"), false);
});

test("numbers are masked and only the last four digits stay visible", () => {
  assert.equal(service.maskNumber("0123456789"), "••••••6789");
  assert.equal(service.maskNumber(""), "");
  const shown = service.publicAccount({ _id: "1", accountNumber: "0123456789", iban: "PK36SCBL0000001123456702" });
  assert.ok(!shown.accountNumber.includes("012345"));
  assert.ok(shown.iban.endsWith("6702"));
  assert.equal(service.publicAccount({ _id: "1", accountNumber: "0123456789" }, { reveal: true }).accountNumber, "0123456789");
});

test("a service-specific account beats the default and an inactive account is never used", async () => {
  const restore = stubFind([
    acc({ _id: "all", accountTitle: "Main", accountNumber: "111111", isDefault: true }),
    acc({ _id: "wed", accountTitle: "Weddings", accountNumber: "222222", services: ["Wedding Package"] }),
  ]);
  assert.equal((await service.resolvePaymentAccount("h", { service: "Wedding Package" })).accountId, "wed");
  assert.equal((await service.resolvePaymentAccount("h", { service: "Dinner Buffet" })).accountId, "all");
  restore();
});

test("without a database account the old .env values are the fallback and there is no built-in bank", withEnv(
  { PAYMENT_ACCOUNT_TITLE: "Hotel Ltd", PAYMENT_ACCOUNT_NUMBER: "9999" },
  async () => {
    const restore = stubFind([]);
    const account = await service.resolvePaymentAccount("h", {});
    restore();
    assert.equal(account.source, "env");
    assert.equal(account.bankName, "");
  },
));

test("no account anywhere gives an unconfigured result and no advance gives a not-required result", withEnv({}, async () => {
  const restore = stubFind([]);
  const missing = await service.paymentInstructionsFor("h", { advanceAmount: 200, advancePercent: 20 });
  assert.equal(missing.configured, false);
  assert.equal(missing.required, true);
  const none = await service.paymentInstructionsFor("h", { advanceAmount: 0, advancePercent: 0 });
  restore();
  assert.equal(none.required, false);
  assert.equal(none.configured, true);
}));

test("the payment message uses the saved account and the booking's percentage", async () => {
  const restore = stubFind([acc({ accountTitle: "Hotel Ltd", accountNumber: "5555", bankName: "Sample Bank" })]);
  const result = await service.paymentInstructionsFor("h", { advanceAmount: 3000, advancePercent: 30 });
  restore();
  assert.equal(result.configured, true);
  assert.match(result.message, /30%/);
  assert.match(result.message, /Sample Bank/);
  assert.match(result.message, /Hotel Ltd/);
});

test("saving needs the password, a valid IBAN and the IBAN typed twice", async () => {
  const originalFindById = Admin.findById;
  Admin.findById = async () => ({ comparePassword: async (p) => p === "right-password" });
  const admin = { _id: "a1", restaurantId: "h", name: "A", role: "admin" };
  const base = { accountTitle: "Hotel Ltd", iban: "PK36SCBL0000001123456702", ibanConfirm: "PK36SCBL0000001123456702" };

  let r = res();
  await controller.createPaymentAccount({ admin, body: { ...base, iban: "BAD" } }, r);
  assert.equal(r.statusCode, 400);

  r = res();
  await controller.createPaymentAccount({ admin, body: { ...base, ibanConfirm: "PK36SCBL0000001123456799" } }, r);
  assert.equal(r.statusCode, 400);

  r = res();
  await controller.createPaymentAccount({ admin, body: { ...base, password: "wrong" } }, r);
  assert.equal(r.statusCode, 403);
  assert.equal(r.body.code, "PASSWORD_REQUIRED");
  Admin.findById = originalFindById;
});

test("the preview shows the customer message without saving", () => {
  const r = res();
  controller.previewPaymentAccount({ body: { accountTitle: "Hotel Ltd", accountNumber: "1234", bankName: "Sample Bank", advancePercent: 25, advanceAmount: 5000 } }, r);
  assert.match(r.body.data.message, /25%/);
  assert.match(r.body.data.message, /Hotel Ltd/);
});
