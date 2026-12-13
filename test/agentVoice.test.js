const test = require("node:test");
const assert = require("node:assert/strict");
const AgentVoice = require("../models/AgentVoice");
const Setting = require("../models/Setting");
const voice = require("../services/agentVoice");
const agentTeam = require("../services/agentTeam");

const HOTEL = "hotel-voice-test";
const PHONE = "923001234567";
const team = () => [
  { id: "daniyal", name: "Daniyal", role: "Guest chat", duties: ["conversation", "handoff", "broadcast", "reporting"], introLine: { en: "I'm Daniyal, I'll look after your questions." } },
  { id: "sana", name: "Sana", role: "Bookings", duties: ["booking", "payment", "events", "follow_up"], introLine: { en: "I'm Sana from bookings.", roman: "Main Sana hoon, bookings se." } },
];

let stored;
const stub = (style) => {
  stored = new Map();
  voice.clearVoiceCache();
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ aiAgents: team(), agentHandoverStyle: style }) }) });
  AgentVoice.findOne = (query) => ({ select: () => ({ lean: async () => stored.get(query.phone) || null }) });
  AgentVoice.findOneAndUpdate = async (query, update) => { stored.set(query.phone, { ...(stored.get(query.phone) || {}), ...update.$set }); };
};

test.afterEach(() => voice.clearVoiceCache());

test("the agent taking over a duty introduces itself once, then stays quiet", async () => {
  stub("team_voice");
  const first = await voice.applyAgentVoice("Which date suits you?", { restaurantId: HOTEL, phone: PHONE, duty: "conversation", language: "en" });
  assert.equal(first, "Which date suits you?", "the first message of a chat has nobody to take over from");
  const second = await voice.applyAgentVoice("7 adults: total Rs 15,995", { restaurantId: HOTEL, phone: PHONE, duty: "booking", language: "en" });
  assert.equal(second, "I'm Sana from bookings.\n7 adults: total Rs 15,995");
  const third = await voice.applyAgentVoice("Send the screenshot here.", { restaurantId: HOTEL, phone: PHONE, duty: "payment", language: "en" });
  assert.equal(third, "Send the screenshot here.", "the same agent owns payment, so there is no second introduction");
  const fourth = await voice.applyAgentVoice("Anything else?", { restaurantId: HOTEL, phone: PHONE, duty: "conversation", language: "en" });
  assert.equal(fourth, "I'm Daniyal, I'll look after your questions.\nAnything else?");
});

test("the introduction is in the customer's language", async () => {
  stub("team_voice");
  await voice.applyAgentVoice("Salam", { restaurantId: HOTEL, phone: PHONE, duty: "conversation", language: "roman" });
  const text = await voice.applyAgentVoice("Total ban gaya", { restaurantId: HOTEL, phone: PHONE, duty: "booking", language: "roman" });
  assert.equal(text, "Main Sana hoon, bookings se.\nTotal ban gaya");
});

test("single_voice never adds an introduction", async () => {
  stub("single_voice");
  await voice.applyAgentVoice("Salam", { restaurantId: HOTEL, phone: PHONE, duty: "conversation", language: "en" });
  assert.equal(await voice.applyAgentVoice("Total", { restaurantId: HOTEL, phone: PHONE, duty: "booking", language: "en" }), "Total");
});

test("no phone, no duty or empty text changes nothing, and a failure still sends the message", async () => {
  stub("team_voice");
  assert.equal(await voice.applyAgentVoice("Hello", { restaurantId: HOTEL, duty: "booking" }), "Hello");
  assert.equal(await voice.applyAgentVoice("Hello", { restaurantId: HOTEL, phone: PHONE }), "Hello");
  Setting.findOne = () => { throw new Error("database down"); };
  voice.clearVoiceCache();
  assert.equal(await voice.applyAgentVoice("Hello", { restaurantId: HOTEL, phone: PHONE, duty: "booking", language: "en" }), "Hello");
});

test("a team saved before duties existed gets its duties from the pages it already has", () => {
  const legacy = [
    { id: "ava", name: "Ava", role: "Query Handling", pages: ["inquiries", "chat", "bookings"] },
    { id: "remy", name: "Remy", role: "Follow-up", pages: ["Reminderspage", "broadcast"] },
    { id: "nova", name: "Nova", role: "Data Managing", pages: ["dashboard", "customers"] },
  ];
  const filled = agentTeam.deriveDuties(legacy);
  assert.doesNotThrow(() => agentTeam.validateDuties(filled));
  assert.deepEqual(filled[0].duties.sort(), ["booking", "conversation", "events", "handoff", "payment"].sort());
  assert.deepEqual(filled[1].duties.sort(), ["broadcast", "follow_up"].sort());
  assert.deepEqual(filled[2].duties, ["reporting"]);
  assert.equal(agentTeam.ownerOf(filled, "conversation").name, "Ava");
  // A team that already assigns duties is left exactly as it is.
  const already = team();
  assert.equal(agentTeam.deriveDuties(already), already);
  assert.deepEqual(agentTeam.deriveDuties([]), []);
});

test("one agent alone gets every duty", () => {
  const filled = agentTeam.deriveDuties([{ id: "solo", name: "Solo", role: "Everything", pages: [] }]);
  assert.doesNotThrow(() => agentTeam.validateDuties(filled));
  assert.equal(filled[0].duties.length, 8);
});
