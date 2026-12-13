const Admin = require('../models/Admin');
const logger = require('../utils/logger');
const { minPasswordLength } = require('../config/authLimits');
const { recordAudit } = require('../services/auditLog');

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
    recordAudit({ req, action: 'staff.created', entity: 'admin', entityId: admin._id, after: { email, role } });

    return res.status(201).json({ success: true, message: 'Admin created', admin: publicAdmin(admin) });
  } catch (error) {
    logger.error('Create admin error:', error.message);
    return fail(res, 500, 'ADMIN_CREATE_FAILED', 'Could not create the account');
  }
};

const sameProperty = (req) => ({ restaurantId: req.admin.restaurantId });
const isSelf = (req, id) => String(req.admin._id) === String(id);

const activeAdminCount = (req, excludeId) => Admin.countDocuments({
  ...sameProperty(req),
  isActive: true,
  role: 'admin',
  _id: { $ne: excludeId },
});

exports.listAdmins = async (req, res) => {
  try {
    const admins = await Admin.find(sameProperty(req)).select('-password').sort({ createdAt: 1 });
    return res.json({ success: true, admins: admins.map(publicAdmin) });
  } catch (error) {
    logger.error('List admins error:', error.message);
    return fail(res, 500, 'ADMIN_LIST_FAILED', 'Could not load the staff list');
  }
};

// Change a person's name, role or active state. You cannot remove your own access or the last active admin.
exports.updateAdmin = async (req, res) => {
  try {
    const target = await Admin.findOne({ _id: req.params.id, ...sameProperty(req) });
    if (!target) return fail(res, 404, 'ADMIN_NOT_FOUND', 'Staff member not found');

    const body = req.body || {};
    const changes = {};
    if (typeof body.name === 'string' && body.name.trim()) changes.name = body.name.trim();
    if (body.role !== undefined) {
      if (!ASSIGNABLE_ROLES.includes(body.role)) return fail(res, 400, 'ADMIN_INVALID_ROLE', 'Role must be admin or manager');
      changes.role = body.role;
    }
    if (body.isActive !== undefined) changes.isActive = Boolean(body.isActive);

    const losesAdminAccess = (changes.role && changes.role !== 'admin') || changes.isActive === false;
    if (losesAdminAccess && target.role === 'admin' && target.isActive) {
      if (isSelf(req, target._id)) return fail(res, 400, 'ADMIN_SELF_LOCKOUT', 'You cannot remove your own admin access');
      if ((await activeAdminCount(req, target._id)) === 0) {
        return fail(res, 400, 'ADMIN_LAST_ADMIN', 'At least one active admin must remain');
      }
    }

    const before = { name: target.name, role: target.role, isActive: target.isActive };
    Object.assign(target, changes);
    await target.save();
    recordAudit({ req, action: 'staff.updated', entity: 'admin', entityId: target._id, before, after: changes });
    return res.json({ success: true, admin: publicAdmin(target) });
  } catch (error) {
    logger.error('Update admin error:', error.message);
    return fail(res, 500, 'ADMIN_UPDATE_FAILED', 'Could not update the account');
  }
};

exports.resetAdminPassword = async (req, res) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < minPasswordLength) {
      return fail(res, 400, 'ADMIN_WEAK_PASSWORD', `Password must be at least ${minPasswordLength} characters`);
    }
    const target = await Admin.findOne({ _id: req.params.id, ...sameProperty(req) });
    if (!target) return fail(res, 404, 'ADMIN_NOT_FOUND', 'Staff member not found');
    target.password = password;
    // The old password's sessions end at once (step P10.7).
    target.sessionVersion = (target.sessionVersion || 0) + 1;
    await target.save();
    recordAudit({ req, action: 'staff.password_reset', entity: 'admin', entityId: target._id });
    return res.json({ success: true, message: 'Password updated' });
  } catch (error) {
    logger.error('Reset admin password error:', error.message);
    return fail(res, 500, 'ADMIN_UPDATE_FAILED', 'Could not update the password');
  }
};
