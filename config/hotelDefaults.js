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

module.exports = { getHotelDefaults };
