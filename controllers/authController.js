const Admin = require('../models/Admin');
const logger = require('../utils/logger');
const { sendCaughtError } = require("../middleware/safeErrors");
const jwt = require('jsonwebtoken');
const { setAuthCookie, clearAuthCookie } = require('../utils/authCookie');
const { permissionsForRole } = require('../config/permissions');
const JWT_EXPIRE = () => process.env.JWT_EXPIRE || '7d';

// ======================
// GENERATE TOKEN (FIXED)
// ======================
const generateToken = (admin) => {
  return jwt.sign(
    {
      id: admin._id,
      email: admin.email,
      restaurantId: admin.restaurantId,
      // A session stays valid only while this matches the account (step P10.7).
      sv: admin.sessionVersion || 0,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: JWT_EXPIRE(),
    }
  );
};

// ======================
// LOGIN (FIXED)
// ======================
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    logger.debug(`🔐 Login attempt: ${email}`);

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    const admin = await Admin.findOne({ email });

    if (!admin) {
      logger.warn(`⚠️ Admin not found: ${email}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const isPasswordCorrect = await admin.comparePassword(password);

    if (!isPasswordCorrect) {
      logger.warn(`⚠️ Invalid password: ${email}`);
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    if (!admin.isActive) {
      logger.warn(`⚠️ Account disabled: ${email}`);
      return res.status(403).json({
        success: false,
        message: 'Account is disabled'
      });
    }

    // 🔥 Generate token with restaurantId
    const token = generateToken(admin);
    setAuthCookie(res, token);

    logger.debug(`✅ Login successful: ${email}`);
    logger.debug(`   Restaurant: ${admin.restaurantId}`);

    res.status(200).json({
      success: true,
      message: 'Login successful',
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        restaurantId: admin.restaurantId,
        permissions: permissionsForRole(admin.role),
      },
    });
  } catch (error) {
    logger.error(`❌ Login error:`, error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// GET CURRENT ADMIN
// ======================
exports.getCurrentAdmin = async (req, res) => {
  try {
    logger.debug(`👤 Get current admin: ${req.adminId}`);

    const admin = await Admin.findById(req.adminId).select('-password');

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    logger.debug(`✅ Admin found: ${admin.email}`);

    res.status(200).json({
      success: true,
      admin: { ...admin.toObject(), permissions: permissionsForRole(admin.role) },
    });
  } catch (error) {
    logger.error(`❌ Get admin error:`, error);
    sendCaughtError(req, res, error);
  }
};

// ======================
// LOGOUT
// ======================
// Signs this person out on every device: every session made before now stops working (step P10.7).
exports.logoutEverywhere = async (req, res) => {
  try {
    await Admin.updateOne({ _id: req.admin._id }, { $inc: { sessionVersion: 1 } });
    clearAuthCookie(res);
    res.json({ success: true, message: "Signed out on every device" });
  } catch (error) {
    logger.error("logoutEverywhere error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.logout = async (req, res) => {
  try {
    logger.debug(`👋 Logout: ${req.admin.email}`);
    clearAuthCookie(res);

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    logger.error(`❌ Logout error:`, error);
    sendCaughtError(req, res, error);
  }
};
