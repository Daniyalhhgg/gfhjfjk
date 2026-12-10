const test = require("node:test");
const assert = require("node:assert/strict");
const { sendIndependently } = require("../utils/whatsappDelivery");

test("continues sending other campaign parts after a template failure", async () => {
  const attempted = [];
  const result = await sendIndependently([
    {
      type: "text",
      send: async () => {
        attempted.push("text");
        throw new Error("Text template is not approved.");
      },
    },
    {
      type: "image",
      send: async () => {
        attempted.push("image");
        return { messages: [{ id: "wamid.image" }] };
      },
    },
    {
      type: "video",
      send: async () => {
        attempted.push("video");
        return { messages: [{ id: "wamid.video" }] };
      },
    },
  ]);

  assert.deepEqual(attempted, ["text", "image", "video"]);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].delivery.type, "text");
  assert.deepEqual(result.successful.map(({ delivery }) => delivery.type), ["image", "video"]);
});
