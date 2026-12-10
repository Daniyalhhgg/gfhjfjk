const test = require("node:test");
const assert = require("node:assert/strict");
const { can, permissionsForRole, PERMISSIONS } = require("../config/permissions");
const requirePermission = require("../middleware/requirePermission");
const Admin = require("../models/Admin");
const { updateAdmin, resetAdminPassword } = require("../controllers/adminController");

const run = (middleware, role) => {
  const req = { admin: role ? { role } : undefined };
  const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let passed = false;
  middleware(req, res, () => { passed = true; });
  return { passed, res };
};

test("admins can do everything in the map and managers only what it allows", () => {
  for (const permission of Object.keys(PERMISSIONS)) assert.equal(can("admin", permission), true, permission);
  assert.equal(can("manager", "payment_accounts.edit"), false);
  assert.equal(can("manager", "payment_accounts.view"), true);
  assert.equal(can("manager", "staff.manage"), false);
  assert.equal(can("manager", "services.edit"), true);
  assert.equal(can(undefined, "services.edit"), false);
  assert.equal(can("admin", "not.a.permission"), false);
});

test("the permission list for a role matches the map", () => {
  assert.ok(permissionsForRole("admin").includes("staff.manage"));
  assert.ok(!permissionsForRole("manager").includes("staff.manage"));
});

test("a manager gets 403 on an admin-only permission and an admin passes", () => {
  const manager = run(requirePermission("payment_accounts.edit"), "manager");
  assert.equal(manager.passed, false);
  assert.equal(manager.res.statusCode, 403);
  assert.equal(manager.res.body.code, "AUTH_FORBIDDEN");
  assert.equal(run(requirePermission("payment_accounts.edit"), "admin").passed, true);
  assert.equal(run(requirePermission("payment_accounts.edit"), undefined).res.statusCode, 403);
});

test("asking for a permission that is not in the map fails at start-up", () => {
  assert.throws(() => requirePermission("typo.permission"));
});

const mockRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const stubAdmin = ({ target, otherActiveAdmins }) => {
  const originalFindOne = Admin.findOne;
  const originalCount = Admin.countDocuments;
  Admin.findOne = async () => target;
  Admin.countDocuments = async () => otherActiveAdmins;
  return () => { Admin.findOne = originalFindOne; Admin.countDocuments = originalCount; };
};
const makeTarget = (fields) => ({ save: async function save() { return this; }, ...fields });

test("you cannot demote or deactivate yourself", async () => {
  const target = makeTarget({ _id: "a1", role: "admin", isActive: true, name: "A" });
  const restore = stubAdmin({ target, otherActiveAdmins: 2 });
  const res = mockRes();
  await updateAdmin({ params: { id: "a1" }, body: { role: "manager" }, admin: { _id: "a1", restaurantId: "h" } }, res);
  restore();
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "ADMIN_SELF_LOCKOUT");
});

test("the last active admin cannot be deactivated by someone else", async () => {
  const target = makeTarget({ _id: "a2", role: "admin", isActive: true, name: "B" });
  const restore = stubAdmin({ target, otherActiveAdmins: 0 });
  const res = mockRes();
  await updateAdmin({ params: { id: "a2" }, body: { isActive: false }, admin: { _id: "a1", restaurantId: "h" } }, res);
  restore();
  assert.equal(res.body.code, "ADMIN_LAST_ADMIN");
});

test("a manager can be changed and an unknown role is rejected", async () => {
  const target = makeTarget({ _id: "m1", role: "manager", isActive: true, name: "M" });
  const restore = stubAdmin({ target, otherActiveAdmins: 1 });
  const ok = mockRes();
  await updateAdmin({ params: { id: "m1" }, body: { isActive: false }, admin: { _id: "a1", restaurantId: "h" } }, ok);
  assert.equal(ok.body.success, true);
  assert.equal(target.isActive, false);
  const bad = mockRes();
  await updateAdmin({ params: { id: "m1" }, body: { role: "owner" }, admin: { _id: "a1", restaurantId: "h" } }, bad);
  restore();
  assert.equal(bad.body.code, "ADMIN_INVALID_ROLE");
});

test("a short reset password is rejected", async () => {
  const res = mockRes();
  await resetAdminPassword({ params: { id: "m1" }, body: { password: "123" }, admin: { _id: "a1", restaurantId: "h" } }, res);
  assert.equal(res.body.code, "ADMIN_WEAK_PASSWORD");
});
