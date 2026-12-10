const { sendText } = require("./whatsappClient");

const sendWhatsAppText = async (phone, message) => {
  await sendText(phone, message);
};

module.exports = { sendWhatsAppText };
