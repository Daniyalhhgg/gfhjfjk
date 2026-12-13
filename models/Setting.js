const mongoose = require("mongoose");
const { activityPlugin } = require("../services/activityLog");
const agentDuties = require("../config/agentDuties");

const agentPromptVersionSchema = new mongoose.Schema({
  revision: { type: Number, required: true },
  content: { type: String, required: true, maxlength: 50000 },
  updatedAt: { type: Date, required: true },
  updatedBy: { type: String, default: "System", trim: true, maxlength: 160 },
}, { _id: false });

const aiAgentSchema = new mongoose.Schema({
  id: { type: String, required: true, match: /^[a-z0-9][a-z0-9-]{1,79}$/ },
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 40 },
  role: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
  // Step P4.10: what this agent does for customers. Empty on agents saved before duties existed.
  duties: { type: [String], default: [], enum: agentDuties.DUTIES },
  active: { type: Boolean, default: true },
  avatar: { type: String, default: "", trim: true, maxlength: 500 },
  tone: { type: String, default: "", trim: true, maxlength: 120 },
  introLine: {
    en: { type: String, default: "", trim: true, maxlength: 200 },
    roman: { type: String, default: "", trim: true, maxlength: 200 },
    ur: { type: String, default: "", trim: true, maxlength: 200 },
  },
  pages: {
    type: [String],
    default: [],
    enum: [
      "dashboard",
      "agentrequests",
      "inquiries",
      "Reminderspage",
      "customers",
      "broadcast",
      "chat",
      "customer-details",
      "bookings",
      "wedding-bookings",
      "corporate-bookings",
    ],
  },
}, { _id: false });

const aiTeamLabelsSchema = new mongoose.Schema({
  title: { type: String, default: "AI team", trim: true, maxlength: 40 },
  subtitle: { type: String, default: "Assigned to this page", trim: true, maxlength: 80 },
}, { _id: false });

const settingSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, unique: true, trim: true },
  // Reasons staff pick from when cancelling a booking. Empty means the starting list is used (step P5.4).
  cancellationReasons: { type: [{ type: String, trim: true, maxlength: 500 }], default: [] },
  // Dashboard comparisons show the plain change instead of a percentage when the earlier value is below this number (step P6.4).
  dashboard: { minComparisonBase: { type: Number, min: 1, max: 1000, default: null } },
  // Notification defaults per role and the escalation time (step P8.9, services/notificationSettings.js).
  notificationSettings: { type: mongoose.Schema.Types.Mixed, default: null },
  // Payment proof recognition (step P2.7). Empty means config/paymentProofDefaults.js.
  paymentProof: {
    aiEnabled: { type: Boolean, default: null },
    model: { type: String, default: '', trim: true, maxlength: 80 },
    amountTolerance: { type: Number, min: 0, max: 100000, default: null },
    minConfidence: { type: Number, min: 0, max: 1, default: null },
    maxImageMb: { type: Number, min: 1, max: 20, default: null },
    dateGraceDays: { type: Number, min: 0, max: 30, default: null },
  },
  // Broadcast limits staff may change; empty means config/broadcastDefaults.js (steps P7.2 and P7.7).
  broadcast: {
    sendDelayMs: { type: Number, min: 0, max: 60000, default: null },
    batchSize: { type: Number, min: 1, max: 500, default: null },
    windowHours: { type: Number, min: 1, max: 168, default: null },
    textMaxLength: { type: Number, min: 1, max: 4096, default: null },
    mediaMaxMb: { image: { type: Number, default: null }, video: { type: Number, default: null }, audio: { type: Number, default: null }, document: { type: Number, default: null } },
  },
  // Hotel identity. Empty values fall back to config/hotelDefaults.js (read through services/hotelConfig.js).
  hotel: {
    name: { type: String, default: "", trim: true, maxlength: 120 },
    logoUrl: { type: String, default: "", trim: true, maxlength: 2000 },
    timezone: { type: String, default: "", trim: true, maxlength: 80 },
    currency: { type: String, default: "", trim: true, maxlength: 10 },
    currencySymbol: { type: String, default: "", trim: true, maxlength: 10 },
    locale: { type: String, default: "", trim: true, maxlength: 20 },
    defaultLanguage: { type: String, default: "", trim: true, maxlength: 20 },
    brandColor: { type: String, default: "", trim: true, match: /^(#[0-9a-fA-F]{6})?$/ },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: String, default: "", trim: true, maxlength: 160 },
  },
  hotelInfo: {
    address: { type: String, default: "", trim: true, maxlength: 1000 },
    mapUrl: { type: String, default: "", trim: true, maxlength: 2000 },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: String, default: "", trim: true, maxlength: 160 },
  },
  bookingPaymentPolicy: {
    advancePercent: { type: Number, default: 20, min: 0, max: 100 },
    deadlineMode: { type: String, enum: ["duration", "same_day", "next_day"], default: "duration" },
    deadlineDurationValue: { type: Number, default: 24, min: 1, max: 365 },
    deadlineDurationUnit: { type: String, enum: ["hours", "days"], default: "hours" },
    deadlineTime: { type: String, default: "17:00", match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    deadlineAction: { type: String, enum: ["pending_alert", "auto_cancel", "no_action"], default: "pending_alert" },
    disabledCategories: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: String, default: "", trim: true, maxlength: 160 },
  },
  aiAgents: { type: [aiAgentSchema], default: [] },
  // single_voice: the conversation agent signs everything. team_voice: the agent who takes over a duty introduces itself once.
  agentHandoverStyle: { type: String, enum: agentDuties.HANDOVER_STYLES, default: agentDuties.DEFAULT_HANDOVER_STYLE },
  aiTeamLabels: { type: aiTeamLabelsSchema, default: () => ({}) },
  followUpReminderDelayMinutes: { type: Number, default: 1440, min: 1, max: 43200 },
  loyalty: {
    enabled: { type: Boolean, default: true },
    visitsForReward: { type: Number, default: 5, min: 1, max: 100 },
    rewardText: { type: String, default: "Chef Special Dessert", trim: true, maxlength: 160 },
  },
  serviceClosures: [{
    _id: false,
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    updatedAt: { type: Date, default: Date.now },
  }],
  dailyRevenueEntries: [{
    _id: false,
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amount: { type: Number, required: true, min: 0 },
    note: { type: String, default: "", trim: true, maxlength: 300 },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: String, default: "", trim: true, maxlength: 160 },
  }],
  agentPrompt: {
    content: { type: String, default: "", maxlength: 50000 },
    revision: { type: Number, default: 0, min: 0 },
    // Which built-in default prompt this text came from. A newer built-in default replaces an older stored prompt once (the old text is kept in history).
    defaultVersion: { type: Number, default: 0, min: 0 },
    updatedAt: { type: Date, default: null },
    updatedBy: { type: String, default: "", trim: true, maxlength: 160 },
    history: { type: [agentPromptVersionSchema], default: [] },
  },
}, { timestamps: true });

settingSchema.plugin(activityPlugin, { entity: "setting" });

module.exports = mongoose.model("Setting", settingSchema);
