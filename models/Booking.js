const mongoose = require("mongoose");
const { resolveCategorySync } = require("../services/categoryService");
const LEGACY_PACKAGE_ALIASES = require("../seeds/data/legacy-package-aliases.json");
const { activityPlugin } = require("../services/activityLog");

const childPolicySnapshotSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  ageLimit: { type: Number, min: 1, max: 18, default: null },
  maxFreeChildren: { type: Number, min: 1, default: null },
  requiresGuardian: { type: Boolean, default: false },
  guardianAccompanied: { type: Boolean, default: null },
  childrenUnderAge: { type: Number, min: 0, default: 0 },
  freeChildren: { type: Number, min: 0, default: 0 },
}, { _id: false });

const bookingSchema = new mongoose.Schema(
  {
    restaurantId: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },

    customerId: {
      type: String,
      required: true,
      index: true,
    },

    customerName: {
      type: String,
      required: true,
      trim: true,
    },

    customerEmail: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
    },

    customerPhone: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },

    package: {
      type: String,
      required: true,
      index: true,
    },
    bookingCategory: {
      type: String,
      default: "",
      trim: true,
      index: true,
    },
    selectedItems: {
      type: [{
        name: { type: String, required: true, trim: true, maxlength: 160 },
        quantity: { type: Number, min: 1, default: 1 },
        unitPrice: { type: Number, min: 0, default: null },
        notes: { type: String, default: "", trim: true, maxlength: 500 },
      }],
      default: [],
    },
    bookingDetails: {
      type: [{
        label: { type: String, required: true, trim: true, maxlength: 100 },
        value: { type: String, required: true, trim: true, maxlength: 500 },
      }],
      default: [],
    },

    numberOfPersons: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    childPolicySnapshot: {
      type: childPolicySnapshotSchema,
      default: () => ({}),
    },

    bookingDate: {
      type: Date,
      required: true,
      index: true,
    },

    bookingTime: {
      type: String,
      required: true,
    },

    roomTypeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RoomType",
      default: null,
      index: true,
    },
    roomType: { type: String, default: "", trim: true },
    checkOutDate: { type: Date, default: null, index: true },
    numberOfRooms: { type: Number, min: 1, default: 1 },

    specialRequests: {
      type: String,
      default: "",
    },

    price: {
      type: Number,
      default: 0,
    },

    status: {
      type: String,
      enum: ["pending", "pending_payment_verification", "confirmed", "checked_in", "completed", "cancelled", "no_show"],
      default: "pending",
      index: true,
    },

    bookingSource: {
      type: String,
      enum: ["whatsapp-bot", "phone", "website", "in-person"],
      default: "whatsapp-bot",
      index: true,
    },

    notes: {
      type: String,
      default: "",
    },
    csRemarks: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },
    handledBy: {
      type: String,
      enum: ["whatsapp-bot", "cs_manual"],
      default: "whatsapp-bot",
      index: true,
    },
    // Set by the workflow from the WhatsApp message id, so a repeated request returns the same booking.
    requestKey: { type: String, default: undefined, trim: true },
    customerLanguage: {
      type: String,
      enum: ["en", "roman", "ur", ""],
      default: "",
    },
    paymentDeclineReason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    paymentProofConfirmedByCustomer: {
      type: Boolean,
      default: false,
    },

    chatHistoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Chat",
    },

    confirmedAt: {
      type: Date,
      default: null,
    },

    confirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    totalAmount: { type: Number, min: 0, default: 0 },
    advanceAmount: { type: Number, min: 0, default: 0 },
    advancePercent: { type: Number, min: 0, max: 100, default: 20 },
    paymentDeadlineAt: { type: Date, default: null, index: true },
    paymentDeadlineAction: { type: String, enum: ["pending_alert", "auto_cancel", "no_action"], default: "no_action" },
    paymentDeadlineHandledAt: { type: Date, default: null },
    paymentStatus: { type: String, enum: ["not_required", "unpaid", "payment_declined", "proof_received", "verifying", "advance_received", "paid", "rejected"], default: "unpaid" },
    paymentMethod: { type: String, default: "", trim: true },
    priceCheck: { type: mongoose.Schema.Types.Mixed, default: null },
    paymentAccountSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    paymentScreenshotUrl: { type: String, default: "", trim: true },
    paymentProofCheck: { type: mongoose.Schema.Types.Mixed, default: null }, // AI reading of the screenshot (step P2.7)
    paymentVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    paymentVerifiedAt: { type: Date, default: null },
    confirmationMessageStatus: { type: String, enum: ["not_sent", "sent", "failed"], default: "not_sent" },
    confirmationMessageError: { type: String, default: "", trim: true, maxlength: 500 },
    cancellationMessageStatus: { type: String, enum: ["not_sent", "sent", "failed"], default: "not_sent" },
    cancellationMessageError: { type: String, default: "", trim: true, maxlength: 500 },
    checkedInAt: { type: Date, default: null },
    // Who cancelled, why, and when the status last changed (step P5.4).
    cancelledBy: {
      type: { type: String, enum: ["staff", "bot", "system", "customer", ""], default: "" },
      id: { type: String, default: "", trim: true },
      name: { type: String, default: "", trim: true },
    },
    cancellationReason: { type: String, default: "", trim: true, maxlength: 500 },
    // Where the booking was before it was cancelled, so staff can restore it there.
    statusBeforeCancellation: { type: String, default: "", trim: true },
    paymentStatusBeforeCancellation: { type: String, default: "", trim: true },
    statusChangedAt: { type: Date, default: null },
    offerApplied: { type: String, default: "", trim: true },
    // The offer the booking used and what it was at that moment (step P3.8).
    offerId: { type: mongoose.Schema.Types.ObjectId, default: null },
    offerSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  {
    timestamps: true,
  }
);

// The time of the last status change, whoever changes it (step P5.4).
bookingSchema.pre("save", function stampStatusChange() {
  if (this.isNew || this.isModified("status")) this.statusChangedAt = new Date();
});

// =========================
// PRE-SAVE: Normalize package name from n8n AI Agent
// =========================
// The service name the AI sent is normalised before it is saved: the Services page decides, through each service's
// own aliases. Spellings from before the Services page kept aliases live in seed data, never in code (step P3.1).
bookingSchema.pre("save", function () {
  if (!this.package) return;
  const known = resolveCategorySync(this.package, this.restaurantId);
  if (known) { this.package = known; return; }
  const legacy = LEGACY_PACKAGE_ALIASES[String(this.package).toLowerCase().trim()];
  if (legacy) this.package = legacy;
  // Anything the hotel does not know stays exactly as the customer wrote it ("Menu 7", "birthday party").
});

// =========================
// INDEXES (OPTIMIZED CRM QUERIES)
// =========================
bookingSchema.index({ restaurantId: 1, status: 1, bookingDate: 1 });
bookingSchema.index({ restaurantId: 1, customerPhone: 1 });
bookingSchema.index({ restaurantId: 1, createdAt: -1 });
bookingSchema.index(
  { restaurantId: 1, requestKey: 1 },
  { unique: true, partialFilterExpression: { requestKey: { $type: "string" } } }
);

bookingSchema.plugin(activityPlugin, { entity: "booking", customerPhone: "customerPhone", statusField: "status" });

module.exports = mongoose.model("Booking", bookingSchema);
