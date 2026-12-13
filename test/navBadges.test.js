const test = require("node:test");
const assert = require("node:assert/strict");
const Chat = require("../models/Chat");
const Booking = require("../models/Booking");
const WeddingBooking = require("../models/WeddingBooking");
const AgentRequest = require("../models/AgentRequest");
const BroadcastCampaign = require("../models/BroadcastCampaign");
const { getNavBadges, MEANINGS } = require("../services/navBadges");
const routes = require("../routes/navRoutes");
const defaults = require("../config/navBadgeDefaults");

const HOTEL = "hotel-nav-test";
let queries;

test.beforeEach(() => {
  queries = [];
  Chat.aggregate = async (pipeline) => { queries.push({ model: "Chat", pipeline }); return [{ total: 3 }]; };
  Booking.countDocuments = async (query) => { queries.push({ model: "Booking", query }); return query.status === "pending" ? 2 : 5; };
  WeddingBooking.countDocuments = async (query) => { queries.push({ model: "WeddingBooking", query }); return 1; };
  AgentRequest.countDocuments = async (query) => { queries.push({ model: "AgentRequest", query }); return 4; };
  BroadcastCampaign.countDocuments = async (query) => { queries.push({ model: "BroadcastCampaign", query }); return 1; };
});

test("each badge counts work waiting, not everything ever loaded", async () => {
  const badges = await getNavBadges(HOTEL);
  assert.equal(badges.chat, 3, "conversations where the customer wrote last");
  assert.equal(badges.agentrequests, 4);
  assert.equal(badges.bookings, 6, "payment proofs from standard and event bookings together");
  assert.equal(badges.bookingsToday, 2);
  assert.equal(badges.broadcast, 1);
  assert.ok(badges.asOf instanceof Date);
});

test("every badge has words a screen reader can read", () => {
  for (const key of ["chat", "agentrequests", "bookings", "bookingsToday", "broadcast"]) {
    assert.ok(String(MEANINGS[key]).trim(), key);
  }
});

test("the chat count is one per conversation, taken from the newest message", async () => {
  await getNavBadges(HOTEL);
  const chat = queries.find((item) => item.model === "Chat").pipeline;
  assert.deepEqual(chat[1], { $sort: { createdAt: -1 } });
  assert.deepEqual(chat[2].$group._id, "$customerPhone");
  assert.deepEqual(chat[3], { $match: { sender: "customer" } });
});

test("proof counts use the two statuses that need a person", async () => {
  await getNavBadges(HOTEL);
  const proof = queries.find((item) => item.model === "Booking" && item.query.paymentStatus);
  assert.deepEqual(proof.query.paymentStatus.$in, defaults.proofStatuses);
});

test("today's pending bookings are counted for the hotel's own day, not UTC", async () => {
  await getNavBadges(HOTEL);
  const today = queries.find((item) => item.model === "Booking" && item.query.status === "pending");
  assert.ok(today.query.bookingDate.$gte instanceof Date);
  assert.ok(today.query.bookingDate.$lt instanceof Date);
  const hours = (today.query.bookingDate.$lt - today.query.bookingDate.$gte) / 3600000;
  assert.ok(hours >= 23 && hours <= 25, `a day is ${hours} hours long`);
});

test("the endpoint is staff-only", () => {
  const layer = routes.stack.find((item) => item.route && item.route.path === "/badges");
  assert.ok(layer);
  assert.equal(layer.route.stack[0].name, "auth");
});
