// Phone helpers shared by the human-handoff features.
const digitsOnly = (value) => String(value || "").replace(/\D/g, "");

// Customers appear as "923001234567", "+92 300 1234567" or "03001234567" in different places,
// so compare them by their last 10 digits.
const phoneKey = (value) => digitsOnly(value).slice(-10);

// True when two numbers are the same customer by their last 10 digits (the matching rule used until phone numbers are
// stored in E.164, step P7.8). A number with fewer than 7 digits never matches.
const matchPhone = (stored, phone) => phoneKey(stored) === phoneKey(phone) && digitsOnly(phone).length >= 7;

// Every spelling a Pakistani number may be stored under (92..., 0..., 0092..., 3...), plus patterns that allow spaces
// and dashes between the digits, for a MongoDB $in lookup.
const phoneLookupValues = (phone) => {
  let digits = digitsOnly(phone);
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return [];

  const variants = new Set([digits]);
  if (digits.startsWith("92") && digits.length === 12) {
    variants.add(`0${digits.slice(2)}`);
    variants.add(`00${digits}`);
  } else if (digits.startsWith("0") && digits.length === 11) {
    variants.add(`92${digits.slice(1)}`);
    variants.add(`0092${digits.slice(1)}`);
  } else if (digits.length === 10 && digits.startsWith("3")) {
    variants.add(`0${digits}`);
    variants.add(`92${digits}`);
    variants.add(`0092${digits}`);
  }

  const values = [...variants];
  const formattedValues = values.map((value) => new RegExp(
    `^\\D*${value.split("").join("\\D*")}\\D*$`
  ));
  return [...values, ...formattedValues];
};

module.exports = { digitsOnly, phoneKey, matchPhone, phoneLookupValues };
