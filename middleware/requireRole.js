// Use after the auth middleware. Allows only admins whose role is in the given list.
const requireRole = (...allowedRoles) => (req, res, next) => {
  const role = req.admin && req.admin.role;
  if (!role || !allowedRoles.includes(role)) {
    return res.status(403).json({
      success: false,
      code: 'AUTH_FORBIDDEN',
      message: 'You do not have permission to do this',
    });
  }
  return next();
};

module.exports = requireRole;
