const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const prepareNode = workflow.nodes.find((node) => node.name === "Prepare follow-up reminder");
const failureReplyNode = workflow.nodes.find((node) => node.name === "Reply: follow-up could not be saved");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const nodeLookup = (values) => (name) => ({ first: () => ({ json: values[name] || {} }) });
const prepareReminder = async (output) => {
  const values = {
    "Read message details": {
      fromNumber: "923001234567",
      toNumber: "123456789",
      messages: [{ id: "wamid.test", timestamp: String(Math.floor(Date.now() / 1000)) }],
      contacts: [{ profile: { name: "Amina" } }],
    },
    "Final customer message": {
      fromNumber: "923001234567",
      userMessage: "I will book tomorrow.",
    },
  };
  const run = new AsyncFunction("$input", "$", prepareNode.parameters.jsCode);
  const result = await run({ first: () => ({ json: { output } }) }, nodeLookup(values));
  return result[0].json;
};

test("parses a reminder JSON object following customer-facing text", async () => {
  const output = [
    "Theek hai, main kal aap se booking ke bare mein follow-up karunga.",
    "```json",
    JSON.stringify({
      action: "create_reminder",
      reminder: { reason: "booking_later", customerMessage: 'I will book tomorrow. Use "later" and {braces}.' },
      customer: { name: "Amina" },
    }),
    "```",
  ].join("\n");

  const prepared = await prepareReminder(output);

  assert.equal(prepared.reply, "Theek hai, main kal aap se booking ke bare mein follow-up karunga.");
  assert.equal(prepared.reason, "booking_later");
  assert.equal(prepared.customerName, "Amina");
  assert.equal(prepared.fromNumber, "923001234567");
  assert.equal(prepared.sourceMessageId, "wamid.test");
});

test("uses the structured reply when the JSON includes one", async () => {
  const prepared = await prepareReminder(
    `Preface text that should not be sent.\n${JSON.stringify({
      action: "create_reminder",
      reply: "Aapko kal follow-up message bhejenge.",
      reminder: { reason: "booking_later" },
    })}`,
  );

  assert.equal(prepared.reply, "Aapko kal follow-up message bhejenge.");
});

test("failure reply gets the recipient from the original WhatsApp message node", () => {
  const expression = failureReplyNode.parameters.recipientPhoneNumber
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const evaluate = new Function("$", `return (${expression});`);
  const getNode = nodeLookup({
    "Read message details": { fromNumber: "923001234567" },
    "Prepare follow-up reminder": {},
  });

  assert.equal(evaluate(getNode), "+923001234567");
});
