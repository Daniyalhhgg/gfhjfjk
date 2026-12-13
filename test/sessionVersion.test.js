// P10.7: a password reset or "sign out everywhere" ends every session made before it; a deactivated account stops at once.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");
const auth = require("../middleware/auth");
const { AUTH_COOKIE_NAME } = require("../utils/authCookie");

const SECRET = "test-secret-long-enough-123";
const run = async (token, account) => {
  process.env.JWT_SECRET = SECRET;
  Admin.findById = () => ({ select: async () => account });
  const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let passed = false;
  await auth({ cookies: { [AUTH_COOKIE_NAME]: token }, originalUrl: "/api/bookings" }, res, () => { passed = true; });
  return { passed, res };
};
const account = (extra = {}) => ({ _id: "a1", email: "a@hotel.test", restaurantId: "h", isActive: true, ...extra });

test("a session made before the version was raised is refused", async () => {
  const token = jwt.sign({ id: "a1", sv: 0 }, SECRET);
  assert.equal((await run(token, account({ sessionVersion: 0 }))).passed, true);
  const after = await run(token, account({ sessionVersion: 1 }));
  assert.equal(after.passed, false);
  assert.equal(after.res.statusCode, 401);
  assert.match(after.res.body.message, /session has ended/);
  assert.equal((await run(jwt.sign({ id: "a1", sv: 1 }, SECRET), account({ sessionVersion: 1 }))).passed, true);
});

test("sessions from before this change (no version in the token) keep working", async () => {
  assert.equal((await run(jwt.sign({ id: "a1" }, SECRET), account())).passed, true);
});

test("a deactivated account is refused on its next request", async () => {
  const result = await run(jwt.sign({ id: "a1", sv: 0 }, SECRET), account({ isActive: false }));
  assert.equal(result.passed, false);
  assert.equal(result.res.statusCode, 401);
});

test("password reset raises the version and the sign-out-everywhere route exists", () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  assert.match(read("controllers/adminController.js"), /target\.sessionVersion = \(target\.sessionVersion \|\| 0\) \+ 1;/);
  assert.match(read("routes/authRoutes.js"), /router\.post\('\/logout-all', auth, logoutEverywhere\)/);
  assert.match(read("controllers/authController.js"), /sv: admin\.sessionVersion \|\| 0/);
});
