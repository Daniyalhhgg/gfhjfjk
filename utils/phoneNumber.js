function normalizeWhatsAppPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0\d{10}$/.test(digits)) return `92${digits.slice(1)}`;
  if (/^\d{10}$/.test(digits)) return `92${digits}`;
  return digits;
}

module.exports = { normalizeWhatsAppPhone };