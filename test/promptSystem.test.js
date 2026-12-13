const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const defaultConfig = require("../config/defaultAgentPrompt.json");
const { isLegacyDefault, PLACEHOLDERS, unknownPlaceholders, fillPrompt } = require("../services/promptTemplate");
const { buildLiveAgentPrompt } = require("../controllers/agentPromptController");

const V10_HASH = "d92ea68506a5777c1e63e5fe32f96c2ba275a0ea3edbef95dd834248415af79e";
const V11_HASH = "8908133d348b91a9d6cd7631ce5bafa27e72f85e9fd4ae88f9af6e6012defeeb";

test("the built-in prompt carries no price a customer could be quoted", () => {
  assert.doesNotMatch(defaultConfig.prompt, /(?:Rs\.?|PKR|₨)\s?[\d,]{3,}/, "a money amount is written in the prompt");
  assert.doesNotMatch(defaultConfig.prompt, /\b\d{1,3},\d{3}\b/, "a thousands figure is written in the prompt");
  assert.match(defaultConfig.prompt, /never send a bracket to the customer/);
});

test("the prompt's own placeholders are all known, and the follow-up delay is replaceable", () => {
  assert.deepEqual(unknownPlaceholders(defaultConfig.prompt), []);
  assert.ok(defaultConfig.prompt.includes("exactly 24 hours after the timestamp"), "the live follow-up delay replaces this exact text");
  assert.ok(defaultConfig.prompt.includes("saying we will follow up in 24 hours"), "the live follow-up delay replaces this exact text");
  const filled = fillPrompt(defaultConfig.prompt, Object.fromEntries(PLACEHOLDERS.map((item) => [item.name, "X"])));
  assert.doesNotMatch(filled, /\{\{/);
});

test("an untouched version 10 prompt is upgraded; the new built-in prompt is not upgraded again", () => {
  assert.equal(defaultConfig.version, 12);
  assert.equal(isLegacyDefault(require("node:crypto").createHash("sha256").update("not the default").digest("hex")), false);
  assert.ok(isLegacyDefault.toString().length > 0);
  const hashes = fs.readFileSync(path.join(__dirname, "..", "services", "promptTemplate.js"), "utf8");
  assert.ok(hashes.includes(V10_HASH), "the version 10 text must count as a built-in default so it is upgraded");
  assert.ok(hashes.includes(V11_HASH), "the version 11 text must count as a built-in default so it is upgraded");
  assert.equal(isLegacyDefault(defaultConfig.prompt), false, "the current default must not be upgraded over itself");
});

test("the customer brief in the prompt keeps the staff promises and stays short", () => {
  const brief = {
    profile: { name: "Sara", language: "roman", visits: 2, preferences: { diet: "vegetarian" }, tags: [] },
    openBookings: [{ service: "Hi-Tea", totalAmount: 15995, paymentStatus: "unpaid", status: "pending", paymentDeadlineAt: null }],
    awaitingPayment: [{ service: "Hi-Tea", totalAmount: 15995, paymentStatus: "unpaid", status: "pending", paymentDeadlineAt: null }],
    pendingReminders: [{ reason: "payment_pending", date: "2026-12-12", time: "10:00" }],
    staffNotes: [{ text: "Corner table promised" }],
    cautions: [{ code: "advance_refused", detail: "Wrong amount" }],
    recentConversation: Array.from({ length: 40 }, (_, index) => ({ from: index % 2 ? "staff" : "customer", text: `line ${index}` })),
  };
  const prompt = buildLiveAgentPrompt({ content: "TEMPLATE", delayMinutes: 1440, livePolicy: "POLICY", agents: [{ id: "a", name: "Daniyal", role: "Guest chat", duties: ["conversation"] }], brief });
  const block = prompt.slice(prompt.indexOf("<customer_brief>"), prompt.indexOf("</customer_brief>"));
  assert.match(block, /Corner table promised/);
  assert.match(block, /advance_refused/);
  assert.match(block, /payment_pending/);
  assert.equal((block.match(/"line /g) || []).length, 10, "only the last ten conversation lines go in the prompt");
  assert.match(block, /line 39/);
  assert.doesNotMatch(block, /line 29/);
  // The workflow already sends the booking numbers; the brief must not repeat a total that could contradict them.
  assert.doesNotMatch(block, /15995/);
  assert.match(block, /booking and payment numbers the live customer CRM booking context is authoritative/);
});

test("the workflow asks the CRM for the prompt with the customer's number, and its reasoning line reads correctly", () => {
  const file = path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json");
  const workflow = JSON.parse(fs.readFileSync(file, "utf8"));
  const promptNode = workflow.nodes.find((node) => node.name === "Load AI instructions from CRM");
  assert.match(promptNode.parameters.url, /agent-prompt\/public/);
  assert.match(promptNode.parameters.url, /&phone=' \+ encodeURIComponent\(\$\('Build menu knowledge for AI'\)/);
  const brain = workflow.nodes.find((node) => node.name === "AI Agent (the brain)");
  assert.match(brain.parameters.options.systemMessage, /by meaning, not exact phrase matching/);
  assert.doesNotMatch(brain.parameters.options.systemMessage, /meaning\?not/);
  // The node that holds the phone number must run before the prompt is fetched.
  const feeds = workflow.connections["Build menu knowledge for AI"].main[0].map((link) => link.node);
  assert.ok(feeds.includes("Load AI instructions from CRM"));
});

test("the offers block states each offer's conditions and tells the bot not to price it", async () => {
  const { offersBlock, draftBlock } = require("../services/promptContext");
  const menus = [{ category: "Hi-Tea", offers: [
    { _id: "o1", title: "Winter Special", code: "WINTER15", type: "percent", value: 15, appliesTo: "per_person", minGuests: 4, isActive: true, validTo: new Date("2026-12-31T00:00:00Z") },
    { _id: "o2", title: "Old", isActive: true, validTo: new Date("2026-01-01T00:00:00Z") },
  ] }];
  const block = await offersBlock("h", { now: new Date("2026-12-11T10:00:00Z"), load: async () => menus });
  assert.match(block, /<offers>[\s\S]*<\/offers>/);
  assert.match(block, /Hi-Tea \| Winter Special \(code WINTER15\) - 15% off, from 4 guests, last day 2026-12-31/);
  assert.doesNotMatch(block, /Old/, "an offer that has ended is never shown to the bot");
  assert.match(block, /Never work out an offer price yourself/);
  assert.equal(await offersBlock("h", { now: new Date(), load: async () => [] }), "");
});

test("the booking draft block says what the server already knows, and nothing when there is no draft", async () => {
  const { draftBlock } = require("../services/promptContext");
  const draft = { category: "Hi-Tea", date: "2026-12-20", slot: "15:00-17:00", adults: 7, children: [], childrenAnswered: true, guardianAccompanied: null, status: "quoted", quote: { total: 15995 } };
  const block = await draftBlock("h", "923001234567", { load: async () => draft });
  assert.match(block, /<booking_draft>/);
  assert.match(block, /"service":"Hi-Tea"/);
  assert.match(block, /"adults":7/);
  assert.match(block, /"total":15995/);
  assert.match(block, /Ask only for what is missing/);
  assert.equal(await draftBlock("h", "923001234567", { load: async () => null }), "");
  assert.equal(await draftBlock("h", "", { load: async () => draft }), "");
});

test("extra blocks reach the prompt", () => {
  const prompt = buildLiveAgentPrompt({ content: "T", delayMinutes: 1440, livePolicy: "P", agents: [], blocks: ["<offers>\nX\n</offers>", ""] });
  assert.match(prompt, /<offers>\nX\n<\/offers>/);
});

test("the prompt tells the bot how to use every live block the CRM sends", () => {
  const prompt = defaultConfig.prompt;
  for (const block of ["<customer_brief>", "<booking_draft>", "<offers>", "<agent_team>"]) {
    assert.ok(prompt.includes(block), `the prompt must explain ${block}`);
  }
  assert.match(prompt, /A line marked "staff" was written by a real person/);
  assert.match(prompt, /Never work out an offer price yourself/);
  assert.match(prompt, /Ask only for what is missing/);
  assert.match(prompt, /advance_refused/);
  assert.match(prompt, /human_handling/);
  assert.match(prompt, /do_not_contact/);
  assert.match(prompt, /If a block is missing, work without it\. Never invent its contents\./);
  // The new section sits between the hard rules and the booking_price tool.
  assert.ok(prompt.indexOf("15. LIVE CONTEXT BLOCKS") > prompt.indexOf("12. HARD RULES"));
  assert.ok(prompt.indexOf("15. LIVE CONTEXT BLOCKS") < prompt.indexOf("16. THE booking_price TOOL"));
});
