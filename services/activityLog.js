const util = require("node:util");
const mongoose = require("mongoose");
const ActivityEvent = require("../models/ActivityEvent");
const { currentContext } = require("./activityContext");
const logger = require("../utils/logger");

// Records every change to important business data (step P5.1). It never stops the change it watches:
// a failure to write the history is logged and the save goes on.

const ALWAYS_IGNORED = ["_id", "__v", "createdAt", "updatedAt"];
const HIDDEN_KEY = /password|token|secret|api[-_]?key/i;
const MASKED_KEY = /iban|account[-_]?number/i;
const LONG_TEXT = 300;
const LONG_LIST = 50;
const UPDATE_MANY_LIMIT = 50;

const connected = () => mongoose.connection.readyState === 1;

// A plain copy: dates become ISO text, ids become text, nothing refers back to the document.
const plain = (value) => {
  if (!value) return null;
  const source = typeof value.toObject === "function" ? value.toObject({ depopulate: true, virtuals: false, getters: false }) : value;
  return JSON.parse(JSON.stringify(source));
};

const maskText = (text) => (text.length <= 4 ? "****" : `${"*".repeat(Math.min(text.length - 4, 12))}${text.slice(-4)}`);

// Secrets are never stored, account numbers keep their last four characters, long text is cut so one edit cannot fill the collection.
const protect = (key, value) => {
  if (HIDDEN_KEY.test(key)) return value === undefined || value === null || value === "" ? value : "[hidden]";
  if (typeof value === "string") {
    if (MASKED_KEY.test(key) && value) return maskText(value);
    if (value.length > LONG_TEXT) return `${value.slice(0, 120)}... (${value.length} characters)`;
    return value;
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, LONG_LIST).map((item) => protect(key, item));
    return value.length > LONG_LIST ? [...items, `... ${value.length - LONG_LIST} more`] : items;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, protect(name, inner)]));
  }
  return value;
};

const protectAll = (object) => (object ? Object.fromEntries(Object.entries(object).map(([key, value]) => [key, protect(key, value)])) : object);

// Which top-level fields differ between two plain copies, with their old and new values.
const diffObjects = (before, after, ignore = []) => {
  const skip = new Set([...ALWAYS_IGNORED, ...ignore]);
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter((key) => !skip.has(key));
  const changed = keys.filter((key) => !util.isDeepStrictEqual((before || {})[key], (after || {})[key]));
  return {
    changed,
    before: Object.fromEntries(changed.map((key) => [key, (before || {})[key] ?? null])),
    after: Object.fromEntries(changed.map((key) => [key, (after || {})[key] ?? null])),
  };
};

// Slots change every time someone books, so the booked counters are left out of the comparison; capacity and status changes still count.
const withoutBookedCounters = (copy) => {
  if (!copy || !Array.isArray(copy.timeSlots)) return copy;
  return { ...copy, timeSlots: copy.timeSlots.map(({ booked, ...rest }) => rest) };
};

const recordActivity = async ({ restaurantId, entityType, entityId, customerPhone = "", action, changedFields = [], before = null, after = null, reason = "" }) => {
  try {
    if (!connected() || !restaurantId) return null;
    const context = currentContext();
    return await ActivityEvent.create({
      restaurantId,
      actor: context.actor,
      entity: { type: entityType, id: String(entityId || "") },
      customerPhone: String(customerPhone || ""),
      action,
      changedFields,
      before: protectAll(before),
      after: protectAll(after),
      reason,
      refId: context.refId || "",
    });
  } catch (error) {
    logger.warn(`Could not write activity event ${entityType}.${action}: ${error.message}`);
    return null;
  }
};

// Numbers are stored as digits only, so "+92 300 1234567" and "923001234567" find the same history.
const phoneOf = (config, copy) => (config.customerPhone && copy ? String(copy[config.customerPhone] || "").replace(/\D/g, "") : "");

// What happened to a record, from its before and after copies. A status change is named separately so it is easy to find.
const describeChange = (config, beforeCopy, afterCopy) => {
  if (!beforeCopy && afterCopy) return { action: "created", changed: [], before: null, after: afterCopy };
  if (beforeCopy && !afterCopy) return { action: "deleted", changed: [], before: beforeCopy, after: null };
  const normalize = config.normalize || ((copy) => copy);
  const diff = diffObjects(normalize(beforeCopy), normalize(afterCopy), config.ignore);
  if (!diff.changed.length) return null;
  const statusChanged = config.statusField && diff.changed.includes(config.statusField);
  return { action: statusChanged ? "status_changed" : "updated", changed: diff.changed, before: diff.before, after: diff.after };
};

const writeChange = async (config, beforeCopy, afterCopy) => {
  const change = describeChange(config, beforeCopy, afterCopy);
  if (!change) return;
  const reference = afterCopy || beforeCopy;
  await recordActivity({
    restaurantId: reference.restaurantId,
    entityType: config.entity,
    entityId: reference._id,
    customerPhone: phoneOf(config, reference),
    action: change.action,
    changedFields: change.changed,
    before: change.before,
    after: change.after,
  });
};

// Add this to a schema (before the model is built):  schema.plugin(activityPlugin, { entity: "booking", customerPhone: "customerPhone" })
// Options: entity (name used in the log), customerPhone (field that holds the customer's number), statusField, ignore (fields that change too often to log),
// normalize (removes parts of a copy that change all the time, such as booked counters).
function activityPlugin(schema, config) {
  // A document saved with .save()
  schema.pre("save", async function rememberBefore() {
    this.$locals.activityWasNew = this.isNew;
    this.$locals.activityBefore = null;
    if (this.isNew || !connected() || !this.isModified()) return;
    try { this.$locals.activityBefore = plain(await this.constructor.findById(this._id).lean()); } catch (error) { logger.warn(`Activity: could not read ${config.entity} before saving: ${error.message}`); }
  });
  schema.post("save", async function writeAfterSave(doc) {
    const wasNew = doc.$locals.activityWasNew;
    const before = doc.$locals.activityBefore;
    doc.$locals.activityBefore = null;
    if (wasNew) return writeChange(config, null, plain(doc));
    if (before) return writeChange(config, before, plain(doc));
    return undefined;
  });

  // Updates and deletes through the model (findOneAndUpdate, updateOne, updateMany, findOneAndDelete, deleteOne, deleteMany)
  const rememberQueryBefore = async function rememberQuery() {
    this._activityBefore = [];
    if (!connected()) return;
    try { this._activityBefore = (await this.model.find(this.getFilter()).limit(UPDATE_MANY_LIMIT).lean()).map(plain); } catch (error) { logger.warn(`Activity: could not read ${config.entity} before updating: ${error.message}`); }
  };
  const afterUpdate = async function writeAfterUpdate(result) {
    const before = this._activityBefore || [];
    this._activityBefore = null;
    if (!connected()) return;
    const ids = before.map((item) => item._id);
    const upsertedId = result && result.upsertedId ? [result.upsertedId] : [];
    const created = !before.length && result && result._id ? [result._id] : upsertedId;
    const fresh = await this.model.find({ _id: { $in: [...ids, ...created] } }).lean();
    const byId = new Map(fresh.map((item) => [String(item._id), plain(item)]));
    for (const item of before) await writeChange(config, item, byId.get(String(item._id)) || null);
    for (const id of created) if (byId.has(String(id))) await writeChange(config, null, byId.get(String(id)));
  };
  const afterDelete = async function writeAfterDelete() {
    const before = this._activityBefore || [];
    this._activityBefore = null;
    for (const item of before) await writeChange(config, item, null);
  };
  for (const hook of ["findOneAndUpdate", "updateOne", "updateMany"]) {
    schema.pre(hook, rememberQueryBefore);
    schema.post(hook, afterUpdate);
  }
  for (const hook of ["findOneAndDelete", "deleteOne", "deleteMany"]) {
    schema.pre(hook, { document: false, query: true }, rememberQueryBefore);
    schema.post(hook, { document: false, query: true }, afterDelete);
  }
  // A document removed with doc.deleteOne()
  schema.pre("deleteOne", { document: true, query: false }, async function rememberDoc() { this.$locals.activityBefore = plain(this); });
  schema.post("deleteOne", { document: true, query: false }, async function writeDoc(doc) { await writeChange(config, doc.$locals.activityBefore || plain(doc), null); });
}

module.exports = { activityPlugin, withoutBookedCounters, recordActivity, diffObjects, protect, protectAll, describeChange, plain };
