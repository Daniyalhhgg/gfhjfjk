const Admin = require('../models/Admin');
const logger = require('../utils/logger');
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
      restaurantId: admin.restaurantId  // 🔥 Add restaurantId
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
    res.status(500).json({
      success: false,
      message: error.message
    });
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
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// ======================
// LOGOUT
// ======================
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
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};
