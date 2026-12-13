const { renderMessage } = require("./messageTemplates");

// What the customer is told when a booking is cancelled (steps P4.2 and P5.4). The wording is a message template,
// so staff can change it on Bot > Message templates; only the reason they picked is filled in here.
const buildCustomerCancellationMessage = async (language, reason, { restaurantId } = {}) => {
  const rendered = await renderMessage("booking_cancelled_customer", language, { REASON: String(reason || "").trim() }, { restaurantId });
  return rendered.text;
};

module.exports = { buildCustomerCancellationMessage };
