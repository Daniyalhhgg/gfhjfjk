const { can, PERMISSIONS } = require('../config/permissions');

// Use after the auth middleware: requirePermission('payment_accounts.edit').
const requirePermission = (permission) => {
  if (!Object.prototype.hasOwnProperty.call(PERMISSIONS, permission)) {
    throw new Error(`Unknown permission: ${permission}`);
  }
  return (req, res, next) => {
    if (!req.admin || !can(req.admin.role, permission)) {
      return res.status(403).json({
        success: false,
        code: 'AUTH_FORBIDDEN',
        message: 'You do not have permission to do this',
      });
    }
    return next();
  };
};

module.exports = requirePermission;
