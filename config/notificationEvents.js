// The notification events (step P8.9). The list is logic, so it lives in code; labels are what staff see in Settings.
// Each event has defaults; the admin changes them per role and each staff member within what the admin allows.
// critical: cannot be muted or switched off by anyone, and rings through Do not disturb and quiet hours.
// whatsapp: an unacknowledged event is escalated on WhatsApp (see services/notificationEscalation.js).

const SOUNDS = Object.freeze(["chime", "bell", "alert", "urgent"]);

const bellOnly = { enabled: true, bell: true, sound: false, soundName: "bell", volume: 60, repeatSeconds: 0, desktop: false, push: false, whatsapp: false };
const withSound = (soundName, extra = {}) => ({ ...bellOnly, sound: true, soundName, volume: 70, ...extra });

const EVENTS = Object.freeze([
  { code: "human_agent", label: "Human agent requested", defaults: withSound("urgent", { repeatSeconds: 30, desktop: true, push: true, whatsapp: true }) },
  { code: "new_booking", label: "New booking received", defaults: withSound("chime", { desktop: true, push: true }) },
  { code: "booking_cancelled", label: "Booking cancelled", defaults: withSound("alert", { desktop: true, push: true }) },
  { code: "booking_changed", label: "Booking changed (date, guests, amount)", defaults: withSound("chime") },
  { code: "payment_proof_received", label: "Payment proof received", defaults: withSound("bell", { desktop: true, push: true }) },
  { code: "payment_received", label: "Payment verified or rejected", defaults: bellOnly },
  { code: "payment_deadline", label: "Payment deadline in 2 hours or passed", defaults: withSound("alert") },
  { code: "customer_declined", label: "Customer declined the advance", defaults: withSound("alert") },
  { code: "customer_frustrated", label: "Customer frustrated", defaults: withSound("urgent", { desktop: true, push: true }) },
  { code: "customer_info_needed", label: "Bot needs information it does not have", defaults: withSound("chime") },
  { code: "event_enquiry", label: "New wedding or corporate enquiry", defaults: withSound("chime", { desktop: true, push: true }) },
  { code: "customer_agreed", label: "Wedding or corporate quotation accepted", defaults: withSound("bell", { desktop: true, push: true }) },
  { code: "reminder_due", label: "Reminder due or no-show detected", defaults: bellOnly },
  { code: "broadcast_failed", label: "Broadcast finished with failures", defaults: withSound("alert") },
  { code: "offer_ending", label: "Offer ends in 24 hours", defaults: bellOnly },
  { code: "offer_ended", label: "Offer ended", defaults: bellOnly },
  { code: "export_ready", label: "Export ready to download", defaults: bellOnly },
  { code: "security_account_changed", label: "Payment account changed", critical: true, defaults: withSound("alert", { desktop: true }) },
  { code: "system_problem", label: "Critical system error (WhatsApp token, n8n stopped, queue stuck)", critical: true, defaults: withSound("urgent", { repeatSeconds: 60, desktop: true, push: true, whatsapp: true }) },
  { code: "customer_message", label: "Normal customer message", defaults: { ...bellOnly, enabled: false, bell: false } },
]);

const EVENT_CODES = Object.freeze(EVENTS.map((event) => event.code));
const eventOf = (code) => EVENTS.find((event) => event.code === code) || null;

module.exports = { EVENTS, EVENT_CODES, SOUNDS, eventOf };
