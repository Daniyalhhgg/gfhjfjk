const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const safetyCode = workflow.nodes.find((node) => node.name === "Check AI reply (safety)").parameters.jsCode;
const { withCommonNodes } = require("./helpers/workflowFixtures");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const runSafety = new AsyncFunction("$input", "$", safetyCode);

async function checkReply({ output, userMessage, recentChat }) {
  const nodes = {
    "Load customer bookings and payments": { data: { bookings: [], eventBookings: [], recentChat } },
    "Build menu knowledge for AI": { menuContext: "[]" },
    "Final customer message": { userMessage },
  };
  const getNode = (name) => ({ first: () => ({ json: withCommonNodes(nodes)[name] || {} }) });
  const result = await runSafety({ first: () => ({ json: { output } }) }, getNode);
  return result[0].json;
}

const selectedLastSlot = {
  customerMessage: "Last slots",
  botReply: "Kal, 28 November ko Dinner Buffet ke liye 8:30 PM to 10:00 PM wala last slot available hai.",
};
const earlierFirstSlot = {
  customerMessage: "Kal first slots",
  botReply: "Kal, 28 November ko Dinner Buffet ke liye 7:00 PM to 8:30 PM wala slot available hai.",
};

test("the confirmed latest slot replaces a stale slot in a booking quote", async () => {
  const result = await checkReply({
    output: "Dinner Buffet, 11 guests, 7:00 PM to 8:30 PM. Total Rs 30,240. Confirm karun?",
    userMessage: "11",
    recentChat: [selectedLastSlot, earlierFirstSlot],
  });

  assert.equal(result.bookingSlotRestored, true);
  assert.match(result.output, /8:30 PM to 10:00 PM/);
  assert.doesNotMatch(result.output, /7:00 PM to 8:30 PM/);
});

test("the confirmed latest slot is preserved in a booking action and its details", async () => {
  const action = {
    action: "create_booking",
    order: {
      category: "Dinner Buffet",
      persons: 11,
      date: "2026-11-28",
      time: "7:00 PM to 8:30 PM",
      bookingDetails: [{ label: "Time slot", value: "7:00 PM to 8:30 PM" }],
    },
  };
  const result = await checkReply({
    output: JSON.stringify(action),
    userMessage: "Kar do",
    recentChat: [
      { customerMessage: "11", botReply: "Dinner Buffet, 11 guests, 7:00 PM to 8:30 PM. Confirm karun?" },
      selectedLastSlot,
      earlierFirstSlot,
    ],
  });

  const corrected = JSON.parse(result.output);
  assert.equal(result.bookingSlotRestored, true);
  assert.equal(corrected.order.time, "8:30 PM to 10:00 PM");
  assert.equal(corrected.order.bookingDetails[0].value, "8:30 PM to 10:00 PM");
});

test("does not invent a slot when no explicit recent slot choice is in chat", async () => {
  const output = "Dinner Buffet, 11 guests, 7:00 PM to 8:30 PM. Confirm karun?";
  const result = await checkReply({
    output,
    userMessage: "11",
    recentChat: [{ customerMessage: "11", botReply: "How many guests?" }],
  });

  assert.equal(result.bookingSlotRestored, undefined);
  assert.equal(result.output, output);
});
