const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");


const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));

test("unlinked media replies use the unreadable-media response from the CRM", () => {
  const replyNode = workflow.nodes.find((node) => node.name === "Reply: file received");
  assert.ok(replyNode, "file-received reply node should exist");

  const expression = replyNode.parameters.textBody;
  assert.match(expression, /^={{[\s\S]+}}$/);

  const evaluate = new Function("$", `return (${expression.slice(3, -2)});`);
  // The text itself comes from the CRM message templates; the node must send exactly what the CRM returned.
  const expectedReply = "Sir, maazrat, main yahan tasveer dekh ya parh nahi sakta.";
  assert.equal(
    evaluate(() => ({ first: () => ({ json: { customerReply: expectedReply } }) })),
    expectedReply,
  );
});
