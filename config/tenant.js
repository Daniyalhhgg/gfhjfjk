// The hotel this deployment serves. The tenant is never taken from a request.
// Multi-hotel support will replace this single value later.
const DEFAULT_RESTAURANT_ID = String(process.env.DEFAULT_RESTAURANT_ID || 'restaurant-1').trim();

module.exports = { DEFAULT_RESTAURANT_ID };
