async function sendIndependently(deliveries) {
  const successful = [];
  const failed = [];
  for (const delivery of deliveries) {
    try {
      successful.push({ delivery, response: await delivery.send() });
    } catch (error) {
      failed.push({ delivery, error });
    }
  }
  return { successful, failed };
}

module.exports = { sendIndependently };
