const axios = require("axios");
const waClient = require("./whatsappClient");
const { pickTemplate, bodyParameters } = require("./whatsappTemplates");

const REASON_CONTEXT = {
  payment_pending: "The customer said they will make or confirm payment later.",
  booking_later: "The customer said they will decide or make a booking later.",
  visit_later: "The customer said they may visit later.",
  general: "This is a customer follow-up reminder.",
};

async function generateMistralReply(reason, customerMessage = "", customerName = "") {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new Error("MISTRAL_API_KEY is not configured; automatic reminder message cannot be generated.");

  const response = await axios.post(
    "https://api.mistral.ai/v1/chat/completions",
    {
      model: "mistral-small",
      messages: [
        {
          role: "system",
          content: "Write a brief, polite WhatsApp follow-up for Hotel d'GATES using the customer's language (English, Roman Urdu, or Urdu). Refer only to the reminder context; do not claim a booking or payment exists. Ask one gentle question. No placeholders or emojis.",
        },
        {
          role: "user",
          content: `Reason: ${REASON_CONTEXT[reason] || REASON_CONTEXT.general}\nCustomer name: ${customerName || "not provided"}\nCustomer's earlier message: ${customerMessage || "not provided"}`,
        },
      ],
      max_tokens: 120,
      temperature: 0.4,
    },
    {
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      timeout: 15000,
    }
  );

  const message = response.data?.choices?.[0]?.message?.content?.trim();
  if (!message) throw new Error("AI reminder service returned an empty message.");
  return message;
}

function whatsappCredentials(toPhone) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) throw new Error("WhatsApp credentials are not configured.");
  const phone = String(toPhone || "").replace(/\D/g, "");
  if (!/^\d{10,15}$/.test(phone)) throw new Error("Reminder recipient phone number is invalid.");
  return { token, phoneNumberId, phone };
}

async function sendWhatsAppMessage(toPhone, message) {
  const { token, phoneNumberId, phone } = whatsappCredentials(toPhone);
  const response = await waClient.sendMessage({
      messaging_product: "whatsapp",
      to: phone,
      type: "text",
      text: { body: message },
    }, { phoneNumberId, accessToken: token, timeout: 15000 });
  return response.data;
}

// Outside the 24-hour window a reminder goes out as a Meta-approved template chosen from the template library by purpose
// (step P7.6). The old .env template name is used only until the library has an approved reminder template.
async function sendWhatsAppTemplate(toPhone, message, { restaurantId, language = "en" } = {}) {
  const { token, phoneNumberId, phone } = whatsappCredentials(toPhone);
  const template = await pickTemplate({ restaurantId: restaurantId || require("../config/tenant").DEFAULT_RESTAURANT_ID, purpose: "reminder", headerType: "none", language: language === "ur" ? "ur" : "en" });
  if (!template) throw Object.assign(new Error("No approved WhatsApp reminder template is available."), { code: "WA_TEMPLATE_MISSING" });
  const response = await waClient.sendMessage({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: template.name,
        language: { code: template.language },
        components: [{ type: "body", parameters: bodyParameters(template, { message }) }],
      },
    }, { phoneNumberId, accessToken: token, timeout: 15000 });

  return response.data;
}

async function fireReminderAutoReply(reminder) {
  const message = await generateMistralReply(reminder.reason, reminder.customerMessage, reminder.customerName);
  const stillInServiceWindow = reminder.customerWindowExpiresAt && new Date() < new Date(reminder.customerWindowExpiresAt);
  const delivery = stillInServiceWindow
    ? await sendWhatsAppMessage(reminder.fromNumber, message)
    : await sendWhatsAppTemplate(reminder.fromNumber, message, { restaurantId: reminder.restaurantId });
  return { success: true, message, messageId: delivery?.messages?.[0]?.id || "" };
}

module.exports = { fireReminderAutoReply, generateMistralReply, sendWhatsAppMessage, sendWhatsAppTemplate };
