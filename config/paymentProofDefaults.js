// Starting values for payment-proof recognition (step P2.7). Staff can override them in Settings (Setting.paymentProof).
// The AI model name is deliberately empty: it is chosen in Settings, never in code.
module.exports = Object.freeze({
  aiEnabled: false, // off until the owner turns it on; the older rule (bot asked for a screenshot in the last 7 days) is used meanwhile
  model: '',
  amountTolerance: 1, // rupees; a screenshot amount this close to the advance counts as a match
  minConfidence: 0.7, // below this the picture is treated as "not sure"
  maxImageMb: 5,
  dateGraceDays: 1, // a payment dated this many days before the booking still counts (late-night bookings)
});
