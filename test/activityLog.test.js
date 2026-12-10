const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const ActivityEvent = require("../models/ActivityEvent");
const activityRoutes = require("../routes/activityRoutes");
const { PERMISSIONS } = require("../config/permissions");
const { activityPlugin, diffObjects, protect, protectAll, describeChange, withoutBookedCounters } = require("../services/activityLog");
const { runWithContext, setActor, currentContext } = require("../services/activityContext");

// A small model that uses the plugin, so the real hooks run without a database.
const sampleSchema = new mongoose.Schema({ restaurantId: String, customerPhone: String, status: String, amount: Number, note: String });
sampleSchema.plugin(activityPlugin, { entity: "sample", customerPhone: "customerPhone", statusField: "status" });
const Sample = mongoose.model("ActivitySample", sampleSchema);

const written = [];
const realCreate = ActivityEvent.create;
const realReadyState = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(mongoose.connection), "readyState");
test.before(() => {
  ActivityEvent.create = async (event) => { written.push(event); return event; };
  Object.defineProperty(mongoose.connection, "readyState", { get: () => 1, configurable: true });
});
test.after(() => {
  ActivityEvent.create = realCreate;
  delete mongoose.connection.readyState;
  if (realReadyState) Object.defineProperty(Object.getPrototypeOf(mongoose.connection), "readyState", realReadyState);
});

const runSave = async (doc, before) => {
  doc.constructor.findById = () => ({ lean: async () => before });
  await schemaHooks().execPre("save", doc, []);
  await schemaHooks().execPost("save", doc, [doc]);
};
const schemaHooks = () => sampleSchema.s.hooks;

test("a changed amount is stored with its before and after values", async () => {
  written.length = 0;
  const before = { _id: new mongoose.Types.ObjectId(), restaurantId: "r1", customerPhone: "9230", status: "pending", amount: 1000 };
  const doc = Sample.hydrate({ ...before });
  doc.amount = 1500;
  await runSave(doc, before);
  assert.equal(written.length, 1);
  assert.equal(written[0].action, "updated");
  assert.deepEqual(written[0].changedFields, ["amount"]);
  assert.deepEqual(written[0].before, { amount: 1000 });
  assert.deepEqual(written[0].after, { amount: 1500 });
  assert.equal(written[0].customerPhone, "9230");
  assert.equal(written[0].entity.type, "sample");
});

test("a status change is named as such", async () => {
  written.length = 0;
  const before = { _id: new mongoose.Types.ObjectId(), restaurantId: "r1", status: "pending", amount: 10 };
  const doc = Sample.hydrate({ ...before });
  doc.status = "confirmed";
  await runSave(doc, before);
  assert.equal(written[0].action, "status_changed");
});

test("saving without a change writes nothing", async () => {
  written.length = 0;
  const before = { _id: new mongoose.Types.ObjectId(), restaurantId: "r1", amount: 10 };
  const doc = Sample.hydrate({ ...before });
  doc.amount = 10;
  await runSave(doc, before);
  assert.equal(written.length, 0);
});

test("a new record is logged as created", async () => {
  written.length = 0;
  const doc = new Sample({ restaurantId: "r1", amount: 5 });
  await schemaHooks().execPre("save", doc, []);
  await schemaHooks().execPost("save", doc, [doc]);
  assert.equal(written[0].action, "created");
  assert.equal(written[0].before, null);
  assert.equal(written[0].after.amount, 5);
});

test("the person who made the change is recorded", async () => {
  written.length = 0;
  const doc = new Sample({ restaurantId: "r1", amount: 5 });
  await runWithContext(async () => {
    setActor({ type: "staff", id: "a1", name: "Sara" });
    await schemaHooks().execPre("save", doc, []);
    await schemaHooks().execPost("save", doc, [doc]);
  });
  assert.deepEqual({ type: written[0].actor.type, name: written[0].actor.name }, { type: "staff", name: "Sara" });
  assert.ok(written[0].refId);
  assert.equal(currentContext().actor.type, "system", "outside a request the actor is the system");
});

test("a failure to write the history never stops the save", async () => {
  ActivityEvent.create = async () => { throw new Error("database down"); };
  const doc = new Sample({ restaurantId: "r1", amount: 5 });
  await schemaHooks().execPre("save", doc, []);
  await assert.doesNotReject(schemaHooks().execPost("save", doc, [doc]));
  ActivityEvent.create = async (event) => { written.push(event); return event; };
});

test("secrets are hidden, account numbers keep four characters, long text is cut", () => {
  assert.equal(protect("password", "secret123"), "[hidden]");
  assert.equal(protect("apiKey", "abc"), "[hidden]");
  assert.match(protect("iban", "PK36SCBL0000001123456702"), /\*+6702$/);
  assert.equal(protect("accountNumber", "12"), "****");
  const cut = protect("content", "x".repeat(1000));
  assert.ok(cut.length < 200 && cut.includes("1000 characters"));
  assert.deepEqual(protectAll({ iban: "PK36SCBL0000001123456702", nested: { token: "t" } }).nested, { token: "[hidden]" });
});

test("only the fields that changed are compared, ignoring timestamps", () => {
  const diff = diffObjects({ a: 1, b: { c: 1 }, updatedAt: "x" }, { a: 1, b: { c: 2 }, updatedAt: "y" });
  assert.deepEqual(diff.changed, ["b"]);
  assert.deepEqual(diff.before, { b: { c: 1 } });
});

test("describeChange covers create, delete, no change and ignored fields", () => {
  assert.equal(describeChange({}, null, { a: 1 }).action, "created");
  assert.equal(describeChange({}, { a: 1 }, null).action, "deleted");
  assert.equal(describeChange({}, { a: 1 }, { a: 1 }), null);
  assert.equal(describeChange({ ignore: ["updatedBy"] }, { updatedBy: "1" }, { updatedBy: "2" }), null);
});

test("slot booked counters do not create history lines but capacity changes do", () => {
  const config = { normalize: withoutBookedCounters };
  const slot = (booked, capacity) => ({ timeSlots: [{ label: "7 PM", capacity, booked }] });
  assert.equal(describeChange(config, slot(1, 50), slot(2, 50)), null);
  assert.deepEqual(describeChange(config, slot(1, 50), slot(1, 60)).changed, ["timeSlots"]);
});

test("the history cannot be changed or deleted", async () => {
  for (const run of [
    () => ActivityEvent.updateOne({}, { action: "x" }).exec(),
    () => ActivityEvent.deleteMany({}).exec(),
    () => ActivityEvent.findOneAndDelete({}).exec(),
  ]) await assert.rejects(run(), (error) => error.code === "ACTIVITY_APPEND_ONLY");
  const doc = ActivityEvent.hydrate({ restaurantId: "r1", action: "created", entity: { type: "x", id: "1" } });
  doc.action = "other";
  await assert.rejects(doc.save(), (error) => error.code === "ACTIVITY_APPEND_ONLY");
});

test("the activity route is read only and needs permission", () => {
  const layers = activityRoutes.stack.filter((layer) => layer.route);
  assert.deepEqual(layers.map((layer) => Object.keys(layer.route.methods)).flat(), ["get"]);
  assert.deepEqual(PERMISSIONS["activity.view"], ["admin", "manager"]);
});

test("every watched model carries the activity plugin", () => {
  const watched = ["Booking", "WeddingBooking", "Menu", "Category", "Slot", "Setting", "PaymentAccount", "MessageTemplate", "KeywordList", "Admin"];
  for (const name of watched) {
    const model = require(`../models/${name}`);
    assert.ok(model.schema.plugins.some((plugin) => plugin.fn === activityPlugin), name);
  }
});

test("an update through findOneAndUpdate is logged from the records before and after", async () => {
  written.length = 0;
  const id = new mongoose.Types.ObjectId();
  const rows = { before: [{ _id: id, restaurantId: "r1", customerPhone: "9230", status: "pending", amount: 10 }], after: [{ _id: id, restaurantId: "r1", customerPhone: "9230", status: "cancelled", amount: 10 }] };
  let reads = 0;
  const query = {
    getFilter: () => ({ _id: id }),
    model: { find: () => { const result = reads === 0 ? rows.before : rows.after; reads += 1; return { limit: () => ({ lean: async () => result }), lean: async () => result }; } },
  };
  await schemaHooks().execPre("findOneAndUpdate", query, []);
  await schemaHooks().execPost("findOneAndUpdate", query, [{ _id: id }]);
  assert.equal(written.length, 1);
  assert.equal(written[0].action, "status_changed");
  assert.deepEqual(written[0].before, { status: "pending" });
  assert.deepEqual(written[0].after, { status: "cancelled" });
});

test("a delete through findOneAndDelete is logged with the record that was removed", async () => {
  written.length = 0;
  const id = new mongoose.Types.ObjectId();
  const query = {
    getFilter: () => ({ _id: id }),
    model: { find: () => ({ limit: () => ({ lean: async () => [{ _id: id, restaurantId: "r1", amount: 7 }] }) }) },
  };
  await schemaHooks().execPre("findOneAndDelete", query, []);
  await schemaHooks().execPost("findOneAndDelete", query, [{ _id: id }]);
  assert.equal(written[0].action, "deleted");
  assert.equal(written[0].before.amount, 7);
  assert.equal(written[0].after, null);
});
