const test = require("node:test");
const assert = require("node:assert/strict");
const { isCustomerInbound, CUSTOMER_INBOUND_FILTER } = require("../utils/inboundChat");

// A broadcast reached only one of three customers who had all talked to the bot that day: the bot saves the customer's
// message and its reply as one row marked sender "bot", so those customers looked outside the 24-hour window and got a
// marketing template that Meta then held back (131049).
test("a bot conversation row with the customer's text counts as the customer writing", () => {
  assert.equal(isCustomerInbound({ sender: "bot", direction: "bot_to_customer", customerMessage: "Hi", botReply: "Hello!" }), true);
  assert.equal(isCustomerInbound({ sender: "customer", customerMessage: "" }), true);
  assert.equal(isCustomerInbound({ direction: "customer_to_bot" }), true);
});

test("rows the customer did not write never open the 24-hour window", () => {
  assert.equal(isCustomerInbound({ sender: "bot", direction: "bot_to_customer", customerMessage: "", botReply: "Menu pictures" }), false);
  assert.equal(isCustomerInbound({ sender: "admin", direction: "admin_to_customer", customerMessage: "  ", botReply: "Offer" }), false);
  assert.equal(isCustomerInbound(null), false);
});

test("the database filter uses the same rule", () => {
  assert.deepEqual(CUSTOMER_INBOUND_FILTER.$or, [{ sender: "customer" }, { direction: "customer_to_bot" }, { customerMessage: { $nin: ["", null] } }]);
});
