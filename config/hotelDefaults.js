// The only place that holds built-in fallback values for hotel identity. They apply until the hotel saves its own
// values in Settings. Every other file must read hotel values through services/hotelConfig.js.
const fromEnv = (key) => String(process.env[key] || '').trim();

const getHotelDefaults = () => ({
  name: '',
  logoUrl: '',
  timezone: fromEnv('DEFAULT_TIMEZONE') || fromEnv('SLOT_TIMEZONE') || 'Asia/Karachi',
  currency: fromEnv('DEFAULT_CURRENCY') || 'PKR',
  currencySymbol: fromEnv('DEFAULT_CURRENCY_SYMBOL') || 'Rs',
  locale: fromEnv('DEFAULT_LOCALE') || 'en-PK',
  defaultLanguage: fromEnv('DEFAULT_LANGUAGE') || 'en',
  brandColor: '',
});

// Advance share of the total that a booking asks for when the hotel has not saved a payment policy,
// and for services where the configurable policy is switched off. Change it with DEFAULT_ADVANCE_PERCENT.
const getAdvanceDefault = () => {
  const raw = fromEnv('DEFAULT_ADVANCE_PERCENT');
  const value = raw === '' ? 20 : Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 20;
};

module.exports = { getHotelDefaults, getAdvanceDefault };
