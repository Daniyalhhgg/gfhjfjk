// One map of who may do what (step P2.1). A route asks for a permission name, never for a role name,
// so changing who can do something is a one-line change here.
const PERMISSIONS = Object.freeze({
  'staff.manage': ['admin'],
  'hotel_settings.edit': ['admin'],
  'payment_accounts.view': ['admin', 'manager'],
  'payment_accounts.edit': ['admin'],
  'payment_policy.edit': ['admin'],
  'error_log.view': ['admin'],
  'services.edit': ['admin', 'manager'],
  'services.view': ['admin', 'manager'],
  'bot.view': ['admin', 'manager'],
  'bot.edit': ['admin', 'manager'],
  'activity.view': ['admin', 'manager'],
  'reports.view': ['admin', 'manager'],
  'customers.view': ['admin', 'manager'],
  'customers.edit': ['admin', 'manager'],
  'broadcast.send': ['admin', 'manager'],
  'broadcast.view': ['admin', 'manager'],
});

const can = (role, permission) => {
  const allowed = PERMISSIONS[permission];
  return Array.isArray(allowed) && allowed.includes(role);
};

// What the CRM screens need to hide actions a person cannot use.
const permissionsForRole = (role) => Object.keys(PERMISSIONS).filter((permission) => can(role, permission));

module.exports = { PERMISSIONS, can, permissionsForRole };
