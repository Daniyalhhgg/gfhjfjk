// What the sidebar badges count (step P6.5).
module.exports = Object.freeze({
  // How far back a conversation or a failed campaign still counts as work waiting.
  unansweredDays: 7,
  // A booking whose payment proof still needs a person to look at it.
  proofStatuses: ['proof_received', 'verifying'],
});
