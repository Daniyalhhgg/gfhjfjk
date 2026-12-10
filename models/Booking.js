const mongoose = require("mongoose");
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
    statusChangedAt: { type: Date, default: null },
    offerApplied: { type: String, default: "", trim: true },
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
bookingSchema.pre("save", async function () {
  const packageMap = {
    // Hi-Tea variations
    "hi-tea buffet": "Hi-Tea Buffet",
    "hi tea buffet": "Hi-Tea Buffet",
    "hitea buffet": "Hi-Tea Buffet",
    "hi tea": "Hi-Tea Buffet",
    "hitea": "Hi-Tea Buffet",

    // Dinner variations
    "dinner buffet": "Dinner Buffet",
    "dinner": "Dinner Buffet",

    // Wedding variations
    "wedding package": "Wedding Package",
    "wedding": "Wedding Package",

    // Room variations
    "room booking": "Room Booking",
    "room": "Room Booking",

    // A la carte restaurant variations
    "a la carte": "À la carte / Restaurant Reservation",
    "à la carte": "À la carte / Restaurant Reservation",
    "d'fusion": "D'Fusion Revolving Restaurant: A La Carte Menu",
    "d fusion": "D'Fusion Revolving Restaurant: A La Carte Menu",
    "fusion revolving restaurant": "D'Fusion Revolving Restaurant: A La Carte Menu",
    "restaurant reservation": "À la carte / Restaurant Reservation",
    "restaurant": "À la carte / Restaurant Reservation",

    // Auditorium / movie night variations
    "auditorium": "Auditorium / Movie Night + Hi-Tea",
    "movie night": "Auditorium / Movie Night + Hi-Tea",
    "movie night + hi-tea": "Auditorium / Movie Night + Hi-Tea",
    "movie night hi tea": "Auditorium / Movie Night + Hi-Tea",
    "movie hi tea": "Auditorium / Movie Night + Hi-Tea",
  };

  if (this.package) {
    const key = this.package.toLowerCase().trim();
    const normalized = packageMap[key];
    if (normalized) {
      // Known package → normalize karo
      this.package = normalized;
    }
    // Unknown → jo customer ne kaha wahi rehne do
    // "Menu 7", "birthday party" etc → as-is save hoga
  }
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
