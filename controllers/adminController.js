const Admin = require('../models/Admin');
const logger = require('../utils/logger');
const { minPasswordLength } = require('../config/authLimits');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ASSIGNABLE_ROLES = ['admin', 'manager'];
const DEFAULT_ROLE = 'manager';

const publicAdmin = (admin) => ({
  id: admin._id,
  name: admin.name,
  email: admin.email,
  role: admin.role,
  restaurantId: admin.restaurantId,
  isActive: admin.isActive,
});

const fail = (res, status, code, message) => res.status(status).json({ success: false, code, message });

// Only an existing admin can create a new account. The new account always belongs to the creator's property.
exports.createAdmin = async (req, res) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const role = body.role || DEFAULT_ROLE;

    if (!name || !EMAIL_PATTERN.test(email)) {
      return fail(res, 400, 'ADMIN_INVALID_INPUT', 'A name and a valid email are required');
    }
    if (password.length < minPasswordLength) {
      return fail(res, 400, 'ADMIN_WEAK_PASSWORD', `Password must be at least ${minPasswordLength} characters`);
    }
    if (!ASSIGNABLE_ROLES.includes(role)) {
      return fail(res, 400, 'ADMIN_INVALID_ROLE', 'Role must be admin or manager');
    }
    if (await Admin.findOne({ email })) {
      return fail(res, 409, 'ADMIN_ALREADY_EXISTS', 'An account with this email already exists');
    }

    const admin = new Admin({ name, email, password, role, restaurantId: req.admin.restaurantId });
    await admin.save();

    return res.status(201).json({ success: true, message: 'Admin created', admin: publicAdmin(admin) });
  } catch (error) {
    logger.error('Create admin error:', error.message);
    return fail(res, 500, 'ADMIN_CREATE_FAILED', 'Could not create the account');
  }
};
