// The duties a customer-facing message can belong to (step P4.10). The list is logic, so it lives in code.
// Each duty is owned by exactly one active agent; the owner's name signs the messages of that duty.
const DUTIES = Object.freeze(['conversation', 'booking', 'payment', 'follow_up', 'events', 'broadcast', 'handoff', 'reporting']);

// What each duty covers, shown next to the duty on the agents page.
const DUTY_COVERS = Object.freeze({
  conversation: 'General chat, questions, answers to "what is your name"',
  booking: 'Quote, booking saved, confirmation, change, cancellation, no-show',
  payment: 'Payment details, proof received, verified, rejected, deadline reminders',
  follow_up: 'Follow-up and welcome reminders',
  events: 'Wedding and corporate enquiries and quotations',
  broadcast: 'Campaign messages',
  handoff: 'Messages while connecting to a human',
  reporting: 'CRM only: dashboard and data pages (no customer messages)',
});

const HANDOVER_STYLES = Object.freeze(['single_voice', 'team_voice']);
const DEFAULT_HANDOVER_STYLE = 'team_voice';

module.exports = { DUTIES, DUTY_COVERS, HANDOVER_STYLES, DEFAULT_HANDOVER_STYLE };
