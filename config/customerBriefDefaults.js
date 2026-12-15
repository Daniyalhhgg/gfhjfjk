// How much the customer brief carries (step P4.7). The bot reads this instead of its own separate memory.
module.exports = Object.freeze({
  recentMessages: 30,
  messageChars: 400,
  openBookings: 8,
  historyBookings: 100,
  reminders: 5,
  requests: 10,
  notes: 20,
  phoneTailDigits: 10,
  // A message after this many quiet hours starts a new conversation, and the bot welcomes the customer again.
  newConversationAfterHours: 12,
});
