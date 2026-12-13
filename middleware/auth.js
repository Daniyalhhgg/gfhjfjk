const jwt = require('jsonwebtoken');
const { setActor } = require("../services/activityContext");
const logger = require('../utils/logger');
const Admin = require('../models/Admin');
const { AUTH_COOKIE_NAME } = require('../utils/authCookie');

const auth = async (req, res, next) => {
  try {
    let token;

    logger.debug(`\n🔐 Auth Middleware:`);
    logger.debug(`   URL: ${req.originalUrl}`);

    token = req.cookies?.[AUTH_COOKIE_NAME];

    // No token provided
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    logger.debug(`   ✅ Token verified`);
    logger.debug(`   Admin ID: ${decoded.id}`);
    logger.debug(`   Email: ${decoded.email}`);
    logger.debug(`   Restaurant: ${decoded.restaurantId}`);

    // Get admin from database
    const admin = await Admin.findById(decoded.id).select("-password");

    if (!admin) {
      logger.warn(`   ❌ Admin not found in database`);
      return res.status(401).json({
        success: false,
        message: "Admin not found",
      });
    }

    if (admin.isActive === false) {
      return res.status(401).json({
        success: false,
        message: "Account is disabled"
      });
    }

    // A password reset or "sign out everywhere" ends sessions made before it (step P10.7).
    if ((decoded.sv || 0) !== (admin.sessionVersion || 0)) {
      return res.status(401).json({
        success: false,
        message: "Your session has ended. Please sign in again."
      });
    }

    // ✅ ATTACH TO REQUEST (IMPORTANT!)
    req.admin = admin;           // 🔥 Full admin object
    req.adminId = admin._id;     // 🔥 Admin ID
    req.restaurantId = admin.restaurantId;  // 🔥 Restaurant ID
    req.decodedToken = decoded;  // 🔥 Decoded token
    setActor({ type: "staff", id: admin._id, name: admin.name || admin.email });

    logger.debug(`   ✅ Admin attached to request`);

    next();
  } catch (error) {
    logger.error(`❌ Auth Error: ${error.message}`);

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: "Invalid token",
        error: error.message
      });
    }

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: "Token expired",
        error: error.message
      });
    }

    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
      error: error.message
    });
  }
};

module.exports = auth;