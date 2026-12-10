const test = require("node:test");
const assert = require("node:assert/strict");
const CustomerProfile = require("../models/CustomerProfile");
const CustomerNote = require("../models/CustomerNote");
const service = require("../services/customerProfileService");
const controller = require("../controllers/customerProfileController");
const profileRoutes = require("../routes/customerProfileRoutes");
const botRoutes = require("../routes/botTextRoutes");
const { PERMISSIONS } = require("../config/permissions");
const { runWithContext, setActor } = require("../services/activityContext");

const HOTEL = "hotel-test";
const PHONE = "923001234567";

// In-memory stand-ins for the two collections.
let profiles;
let notes;
test.beforeEach(() => {
  profiles = new Map();
  notes = [];
  CustomerProfile.findOne = (query) => ({ lean: async () => profiles.get(query.phone) || null });
  CustomerProfile.findOneAndUpdate = (query, update) => ({
    lean: async () => {
      const row = profiles.get(query.phone) || { restaurantId: query.restaurantId, phone: query.phone, preferences: {} };
      for (const [path, value] of Object.entries(update.$set)) {
        if (path.includes(".")) { const [group, key] = path.split("."); row[group] = { ...(row[group] || {}), [key]: value }; } else row[path] = value;
      }
      profiles.set(query.phone, row);
      return row;
    },
  });
  CustomerNote.create = async (note) => { const row = { _id: String(notes.length + 1), at: new Date(), ...note }; notes.push(row); return { toObject: () => row }; };
  CustomerNote.find = (query) => {
    const rows = notes.filter((note) => note.phone === query.phone && (!query.visibility || note.visibility === query.visibility));
    return { sort: () => ({ limit: () => ({ lean: async () => rows }) }) };
  };
  CustomerNote.findOneAndDelete = async (query) => {
    const index = notes.findIndex((note) => note._id === query._id && note.phone === query.phone);
    return index < 0 ? null : notes.splice(index, 1)[0];
  };
});

test("a customer without a profile gets an empty one", async () => {
  const profile = await service.getProfile(HOTEL, "+92 300 1234567");
  assert.equal(profile.phone, PHONE);
  assert.deepEqual(profile.tags, []);
  assert.equal(profile.doNotContact, false);
  assert.equal(profile.preferences.diet, "");
});

test("preferences, tags and the do-not-contact flag are saved; unknown fields are ignored", async () => {
  const saved = await service.updateProfile(HOTEL, PHONE, { preferences: { diet: "vegetarian", children: "2 kids", colour: "red" }, tags: ["VIP", "vip", " wedding "], doNotContact: true, unknown: 1 }, "staff");
  assert.equal(saved.preferences.diet, "vegetarian");
  assert.equal(saved.preferences.children, "2 kids");
  assert.equal(saved.preferences.colour, undefined);
  assert.deepEqual(saved.tags, ["vip", "wedding"]);
  assert.equal(saved.doNotContact, true);
  assert.equal(saved.unknown, undefined);
});

test("marketing consent records the value, the time and who gave it", async () => {
  const saved = await service.updateProfile(HOTEL, PHONE, { marketingConsent: true }, "bot");
  assert.equal(saved.marketingConsent.value, true);
  assert.equal(saved.marketingConsent.source, "bot");
  assert.ok(saved.marketingConsent.at instanceof Date);
});

test("wrong types and empty updates are refused", async () => {
  for (const patch of [{ tags: "vip" }, { doNotContact: "yes" }, { preferences: "x" }, { marketingConsent: 1 }, { tags: Array(21).fill("a") }, { preferences: { diet: "x".repeat(121) } }, {}]) {
    await assert.rejects(service.updateProfile(HOTEL, PHONE, patch, "staff"), (error) => error.code === "VALIDATION_FAILED", JSON.stringify(patch).slice(0, 40));
  }
  await assert.rejects(service.getProfile(HOTEL, "abc"), (error) => error.code === "VALIDATION_FAILED");
});

test("a bot note is shown to the bot and a staff note is not", async () => {
  await service.addNote(HOTEL, PHONE, { text: "Prefers a quiet table", visibility: "bot" });
  await service.addNote(HOTEL, PHONE, { text: "Was rude to the waiter last time", visibility: "staff" });
  const brief = await service.botView(HOTEL, PHONE);
  assert.deepEqual(brief.notes.map((note) => note.text), ["Prefers a quiet table"]);
  const staff = await service.listNotes(HOTEL, PHONE);
  assert.equal(staff.length, 2);
});

test("a note records who wrote it", async () => {
  const note = await runWithContext(async () => {
    setActor({ type: "staff", id: "a1", name: "Sara" });
    return service.addNote(HOTEL, PHONE, { text: "Called about a wedding" });
  });
  assert.deepEqual({ type: note.author.type, name: note.author.name, visibility: note.visibility }, { type: "staff", name: "Sara", visibility: "staff" });
});

test("a note needs text and a valid visibility", async () => {
  await assert.rejects(service.addNote(HOTEL, PHONE, { text: "   " }), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(service.addNote(HOTEL, PHONE, { text: "x".repeat(1001) }), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(service.addNote(HOTEL, PHONE, { text: "ok", visibility: "public" }), (error) => error.code === "VALIDATION_FAILED");
});

test("deleting a note of another customer is not possible", async () => {
  const note = await service.addNote(HOTEL, PHONE, { text: "mine" });
  await assert.rejects(service.deleteNote(HOTEL, "923009999999", note._id), (error) => error.code === "NOT_FOUND");
  await service.deleteNote(HOTEL, PHONE, note._id);
  assert.equal((await service.listNotes(HOTEL, PHONE)).length, 0);
});

test("the bot can set preferences but not the customer's name", async () => {
  let sent;
  const res = { json: (body) => { sent = body; } };
  await controller.botUpdate({ restaurantId: HOTEL, body: { phone: PHONE, displayName: "Hacker", preferences: { diet: "no nuts" } } }, res, (error) => { throw error; });
  assert.equal(sent.data.preferences.diet, "no nuts");
  assert.equal(sent.data.displayName, undefined);
});

test("the routes need the right permissions", () => {
  const routes = profileRoutes.stack.filter((layer) => layer.route).map((layer) => `${Object.keys(layer.route.methods)[0]} ${layer.route.path}`);
  assert.deepEqual(routes.sort(), ["delete /:phone/notes/:noteId", "get /:phone/notes", "get /:phone/profile", "get /:phone/timeline", "patch /:phone/profile", "post /:phone/notes"]);
  assert.deepEqual(PERMISSIONS["customers.edit"], ["admin", "manager"]);
  const botPaths = botRoutes.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
  assert.ok(botPaths.includes("/bot/customer/:phone") && botPaths.includes("/bot/customer/preferences"));
});
