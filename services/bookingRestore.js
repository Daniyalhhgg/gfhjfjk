// Bringing a cancelled booking back to the stage it was at before it was cancelled.

// The statuses a standard booking can go back to. An older cancelled booking does not know its earlier status, so it
// goes back to "pending" and staff move it on from there.
const RESTORABLE_STATUSES = Object.freeze(["pending", "pending_payment_verification", "confirmed", "checked_in", "completed", "no_show"]);
const DEFAULT_RESTORED_STATUS = "pending";
// These statuses take a place in a time slot or a room, so the place must still be free.
const SLOT_HOLDING_STATUSES = Object.freeze(["pending", "pending_payment_verification", "confirmed", "checked_in"]);

// An event booking that is cancelled is at the "no_booking" stage.
const CLOSED_EVENT_STAGE = "no_booking";
const DEFAULT_EVENT_STAGE = "inquiry";
// From these stages on, the hall is booked for the event date.
const VENUE_HOLDING_STAGES = Object.freeze(["confirmed", "finalization", "reminder", "event_setup"]);

const statusToRestore = (booking) => (
  RESTORABLE_STATUSES.includes(booking && booking.statusBeforeCancellation) ? booking.statusBeforeCancellation : DEFAULT_RESTORED_STATUS
);

// The stage an event booking was at just before its last move to "no_booking".
const stageToRestore = (booking) => {
  const history = Array.isArray(booking && booking.stageHistory) ? booking.stageHistory : [];
  let closedAt = history.length;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index] && history[index].stage === CLOSED_EVENT_STAGE) { closedAt = index; break; }
  }
  for (let index = closedAt - 1; index >= 0; index -= 1) {
    const stage = history[index] && history[index].stage;
    if (stage && stage !== CLOSED_EVENT_STAGE) return stage;
  }
  return DEFAULT_EVENT_STAGE;
};

const holdsSlot = (status) => SLOT_HOLDING_STATUSES.includes(status);
const holdsVenue = (stage) => VENUE_HOLDING_STAGES.includes(stage);

module.exports = { statusToRestore, stageToRestore, holdsSlot, holdsVenue, CLOSED_EVENT_STAGE, RESTORABLE_STATUSES };
