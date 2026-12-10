// Starting values for broadcast campaigns. Staff can override them in Settings (Setting.broadcast); these only apply
// where nothing is saved. Nothing about a specific hotel is in this file.
module.exports = Object.freeze({
  windowHours: 24, // WhatsApp lets free messages go to a customer for this long after their last message
  sendDelayMs: 250, // pause between recipients, to stay inside WhatsApp's rate limits
  batchSize: 20, // recipients handled per worker round before the progress is saved and pushed to the screen
  textMaxLength: 1024,
  maxPartAttempts: 3, // tries per message part when WhatsApp says "retry" (rate limit)
  retryDelayMs: 2000,
  leaseMinutes: 30, // how long a worker owns a running campaign before another may take it over
  mediaMaxMb: Object.freeze({ image: 5, video: 16, audio: 16, document: 100 }),
});
