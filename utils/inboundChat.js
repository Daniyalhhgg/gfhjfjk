// Did the customer write this chat row? A normal bot conversation is stored as ONE row that holds the customer's
// message and the bot's reply, marked sender "bot". So the customer's own text counts as inbound too; without it,
// every customer who talked to the bot looked outside the 24-hour window and got a marketing template.
const hasCustomerText = (row) => String((row && row.customerMessage) || "").trim() !== "";

const isCustomerInbound = (row) => Boolean(row) && (row.sender === "customer" || row.direction === "customer_to_bot" || hasCustomerText(row));

// The same rule as a MongoDB filter.
const CUSTOMER_INBOUND_FILTER = Object.freeze({
  $or: [{ sender: "customer" }, { direction: "customer_to_bot" }, { customerMessage: { $nin: ["", null] } }],
});

module.exports = { isCustomerInbound, CUSTOMER_INBOUND_FILTER };
