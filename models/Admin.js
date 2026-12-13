const mongoose = require('mongoose');
const { activityPlugin } = require("../services/activityLog");
const bcrypt = require('bcryptjs');

const adminSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
  },
  password: {
    type: String,
    required: true,
    minlength: 6,
  },
  role: {
    type: String,
    enum: ['admin', 'manager'],
    default: 'admin',
  },
  restaurantId: {
    type: String,
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  // Raised to end every signed-in session of this person: password reset, "sign out everywhere" (step P10.7).
  sessionVersion: {
    type: Number,
    default: 0,
  },
  // This person's own notification and sound choices (step P8.9, services/notificationSettings.js).
  notificationPrefs: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// ✅ Updated Password Hashing Middleware (Modern Way - No 'next' error)
adminSchema.pre('save', async function () {
  // اگر password تبدیل نہ ہوا ہو تو کچھ نہ کریں
  if (!this.isModified('password')) return;

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
  } catch (error) {
    throw error;
  }
});

// Compare password method
adminSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

adminSchema.plugin(activityPlugin, { entity: "admin" });

module.exports = mongoose.model('Admin', adminSchema);
