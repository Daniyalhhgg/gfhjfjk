// Offer settings (step P3.8). Values here are logic, not hotel content.
module.exports = Object.freeze({
  types: ['percent', 'fixed_off', 'fixed_price', 'free_item', 'custom_text'],
  appliesTo: ['per_person', 'per_booking'],
  statuses: ['draft', 'scheduled', 'active', 'ended', 'disabled'],
  // Types that change the price. free_item and custom_text are text only.
  priceTypes: ['percent', 'fixed_off', 'fixed_price'],
  maxPercent: 100,
  endingSoonHours: 24,
  // How often the server checks for offers that ended or end within a day.
  lifecycleIntervalMs: 10 * 60 * 1000,
});
