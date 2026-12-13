// Turns a draft answer into the words the customer reads (step P4.11). Every sentence comes from the message templates,
// so staff can change the wording on Bot Messages & Words and the numbers always come from the server.
const messageTemplates = require("./messageTemplates");

// renderMessage answers { text, language, ... }; only the text is needed here.
const renderMessage = async (...args) => (await messageTemplates.renderMessage(...args)).text;
const { getHotel } = require("./hotelConfig");
const { applyAgentVoice } = require("./agentVoice");

const formatAmount = (value, hotel) => {
  const symbol = hotel.currencySymbol || hotel.currency || "";
  let number;
  try { number = Number(value).toLocaleString(hotel.locale || undefined, { maximumFractionDigits: 2 }); } catch { number = String(value); }
  return `${symbol} ${number}`.trim();
};

const quoteText = async (quote, language, restaurantId) => {
  const hotel = await getHotel(restaurantId);
  const lines = [];
  for (const line of quote.lines) {
    if (line.kind === "offer") {
      lines.push(await renderMessage("quote_offer_line", language, { TITLE: line.title || "Offer", AMOUNT: formatAmount(Math.abs(line.amount), hotel) }, { restaurantId }));
    } else if (line.kind === "adults") {
      lines.push(await renderMessage("quote_adults_line", language, { COUNT: line.count, UNIT: formatAmount(line.unitPrice, hotel), AMOUNT: formatAmount(line.amount, hotel) }, { restaurantId }));
    } else if (line.kind === "children_full_price") {
      lines.push(await renderMessage("quote_children_full_line", language, { COUNT: line.count, AGES: line.ageText, AMOUNT: formatAmount(line.amount, hotel) }, { restaurantId }));
    } else if (line.priceType === "free") {
      lines.push(await renderMessage("quote_children_free_line", language, { COUNT: line.count, AGES: line.ageText }, { restaurantId }));
    } else {
      lines.push(await renderMessage("quote_children_paid_line", language, { COUNT: line.count, AGES: line.ageText, UNIT: formatAmount(line.unitPrice, hotel), AMOUNT: formatAmount(line.amount, hotel) }, { restaurantId }));
    }
  }
  lines.push(await renderMessage("quote_total_line", language, { TOTAL: formatAmount(quote.total, hotel) }, { restaurantId }));
  return lines.join("\n");
};

// The text for one draft answer: the next question, or the quote followed by the confirmation question.
const draftText = async (result, language, restaurantId, phone = "") => {
  const voice = (text) => applyAgentVoice(text, { restaurantId, phone, duty: "booking", language });
  if (result.status === "need_info" && result.nextQuestion) {
    return voice(await renderMessage(result.nextQuestion, language, result.params || {}, { restaurantId }));
  }
  if ((result.status === "quoted" || result.status === "confirmed") && result.quote?.ok) {
    const body = await quoteText(result.quote, language, restaurantId);
    if (result.status === "confirmed") return voice(body);
    return voice(`${body}\n${await renderMessage("quote_confirm_ask", language, {}, { restaurantId })}`);
  }
  return "";
};

module.exports = { quoteText, draftText, formatAmount };
