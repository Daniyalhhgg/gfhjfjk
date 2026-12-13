// HANDOVER 5.B.3 (P1.6): errors a handler catches itself are answered with a catalogue code. Internal text (database
// messages, index names, stack) never reaches the response; messages the code wrote on purpose still do.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const AppError = require("../errors/AppError");
const logger = require("../utils/logger");
const { sendCaughtError, maskServerErrors } = require("../middleware/safeErrors");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const req = { method: "POST", originalUrl: "/api/weddings/1/confirm" };
const makeRes = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const capture = (callback) => {
  const original = logger.error;
  const lines = [];
  logger.error = (...args) => lines.push(args.join(" "));
  try { callback(lines); } finally { logger.error = original; }
};

test("an AppError keeps its own code, status and message", () => {
  const res = makeRes();
  sendCaughtError(req, res, new AppError("SERVICE_INACTIVE"));
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "SERVICE_INACTIVE");
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, "This service is switched off, so it cannot be booked.");
});

test("a duplicate record is a CONFLICT without the database's index text", () => {
  capture((lines) => {
    const res = makeRes();
    sendCaughtError(req, res, Object.assign(new Error("E11000 duplicate key error collection: hotel_bot.weddinghalldates index: hallId_1_date_1"), { code: 11000 }));
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "CONFLICT");
    assert.equal(JSON.stringify(res.body).includes("E11000"), false);
    assert.equal(lines.length, 1, "the detail is logged once");
    assert.ok(lines[0].includes(res.body.referenceId));
  });
});

test("a message the code wrote on purpose with a 4xx status is kept, with the code for that status", () => {
  const res = makeRes();
  sendCaughtError(req, res, Object.assign(new Error("Unknown wedding add-on: Fireworks"), { status: 400 }));
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "VALIDATION_FAILED");
  assert.equal(res.body.message, "Unknown wedding add-on: Fireworks");

  const notFound = makeRes();
  sendCaughtError(req, notFound, Object.assign(new Error("Room type not found."), { status: 404 }), { extra: { available: false } });
  assert.equal(notFound.body.code, "NOT_FOUND");
  assert.equal(notFound.body.available, false, "fields the screen reads are kept");
});

test("a handler's own refusal keeps its status and message, but a database error under it does not", () => {
  const own = makeRes();
  sendCaughtError(req, own, new Error("The selected hall/date is no longer available. Check the wedding hall calendar and offer another date."), { status: 409 });
  assert.equal(own.statusCode, 409);
  assert.equal(own.body.code, "CONFLICT");
  assert.match(own.body.message, /no longer available/);

  capture((lines) => {
    const res = makeRes();
    const castError = new mongoose.Error.CastError("ObjectId", "zzz", "_id");
    sendCaughtError(req, res, castError, { status: 409 });
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.code, "INTERNAL_ERROR");
    assert.equal(JSON.stringify(res.body).includes("ObjectId"), false);
    assert.equal(lines.length, 1);

    const bug = makeRes();
    sendCaughtError(req, bug, new TypeError("Cannot read properties of undefined (reading 'hallName')"), { status: 409 });
    assert.equal(bug.statusCode, 500);
    assert.equal(JSON.stringify(bug.body).includes("hallName"), false);
  });
});

test("an internal error is reported once, not again by the 500 mask", () => {
  capture((lines) => {
    const res = makeRes();
    maskServerErrors(req, res, () => {});
    sendCaughtError(req, res, new Error("connection reset"));
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.code, "INTERNAL_ERROR");
    assert.equal(lines.length, 1);
    assert.ok(lines[0].includes(res.body.referenceId));
  });
});

test("batch 1: no handler sends error.message with a status taken from the error or a fixed 409 any more", () => {
  for (const file of ["corporateController", "weddingController", "slotController", "roomController", "broadcastScheduleController"]) {
    const source = read(`controllers/${file}.js`);
    assert.doesNotMatch(source, /res\.status\(error\.(status|code)[^)]*\)\.json\(\{ success: false, message: error\.message/, file);
    assert.doesNotMatch(source, /res\.status\(409\)\.json\(\{ success: false, message: error\.message/, file);
    assert.doesNotMatch(source, /error\.message\.startsWith\(/, file);
  }
});

// Batches 2 and 3: every controller answers its caught errors through sendCaughtError.
// Still open, on purpose: reminderController sends its errors in an "error" text field that the Reminders page
// reads, and bookingController keeps the friendly 502/503/415 texts of a failed WhatsApp media download.
const STILL_OPEN = { reminderController: 2 };

test("no controller sends a raw error.message from a 500 or from an error's own status", () => {
  const dir = path.join(__dirname, "..", "controllers");
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith(".js"))) {
    const source = read(`controllers/${name}`);
    const file = name.replace(/\.js$/, "");
    assert.doesNotMatch(source, /res\.status\(500\)\.json\(\{\s*success: false,\s*message: (error|err|e)(\.response\?\.data\?\.error\?\.message \|\| error)?\.message/, file);
    assert.doesNotMatch(source, /res\.status\((error|err|e)\.code === 11000 \? 409 : 500\)/, file);
    const ownStatus = (source.match(/res\.status\((error|err|e)\.status \|\| 500\)/g) || []).length;
    assert.equal(ownStatus, STILL_OPEN[file] || 0, `${file}: answers with the error's own status`);
  }
});
