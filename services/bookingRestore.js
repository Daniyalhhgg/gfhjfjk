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

// A booking cancelled before restore existed did not keep its status or payment status. When the cancellation itself
// marked the payment rejected (the decline reason is the cancellation reason), the booking's own data says where it was:
// a payment screenshot on file means the proof waits for staff to verify it; otherwise the advance is still unpaid.
const legacyPaymentRestore = (booking) => {
  if (!booking || booking.statusBeforeCancellation || booking.paymentStatusBeforeCancellation) return null;
  const reason = String(booking.cancellationReason || "").slice(0, 500);
  if (booking.paymentStatus !== "rejected" || !reason || booking.paymentDeclineReason !== reason) return null;
  if (Number(booking.advancePercent) === 0) return { status: "pending", paymentStatus: "not_required" };
  if (booking.paymentScreenshotUrl) return { status: "pending_payment_verification", paymentStatus: "proof_received" };
  return { status: "pending", paymentStatus: "unpaid" };
};

const holdsSlot = (status) => SLOT_HOLDING_STATUSES.includes(status);
const holdsVenue = (stage) => VENUE_HOLDING_STAGES.includes(stage);

module.exports = { statusToRestore, legacyPaymentRestore, stageToRestore, holdsSlot, holdsVenue, CLOSED_EVENT_STAGE, RESTORABLE_STATUSES };
