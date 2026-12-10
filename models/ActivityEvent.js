const mongoose = require("mongoose");
const AppError = require("../errors/AppError");

// One line in the history of the hotel: who did what to which record, with the values before and after (step P5.1).
// The collection is append-only: nothing in the CRM can change or delete a line, and the hooks below refuse it.
const activityEventSchema = new mongoose.Schema({
  restaurantId: { type: String, required: true, trim: true },
  at: { type: Date, default: Date.now },
  actor: {
    type: { type: String, enum: ["staff", "bot", "system", "customer"], default: "system" },
    id: { type: String, default: "", trim: true, maxlength: 60 },
    name: { type: String, default: "", trim: true, maxlength: 160 },
  },
  entity: {
    type: { type: String, required: true, trim: true, maxlength: 60 },
    id: { type: String, default: "", trim: true, maxlength: 80 },
  },
  customerPhone: { type: String, default: "", trim: true, maxlength: 30 },
  action: { type: String, required: true, trim: true, maxlength: 80 },
  changedFields: { type: [String], default: [] },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  reason: { type: String, default: "", trim: true, maxlength: 300 },
  refId: { type: String, default: "", trim: true, maxlength: 40 },
}, { versionKey: false });

activityEventSchema.index({ restaurantId: 1, "entity.type": 1, "entity.id": 1, at: -1 });
activityEventSchema.index({ restaurantId: 1, customerPhone: 1, at: -1 });
activityEventSchema.index({ restaurantId: 1, at: -1 });

const refuse = () => { throw new AppError("ACTIVITY_APPEND_ONLY"); };
for (const hook of ["updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"]) {
  activityEventSchema.pre(hook, refuse);
}
activityEventSchema.pre("save", function refuseChange() { if (!this.isNew) refuse(); });
activityEventSchema.pre("deleteOne", { document: true, query: false }, refuse);

module.exports = mongoose.models.ActivityEvent || mongoose.model("ActivityEvent", activityEventSchema);
