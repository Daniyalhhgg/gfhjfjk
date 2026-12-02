const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");
const authController = require("../controllers/authController");
const auth = require("../middleware/auth");
const csrfOrigin = require("../middleware/csrfOrigin");

const withEnv = async (values, callback) => {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    await callback();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const mockResponse = () => ({
  statusCode: 200,
  cookies: [],
  clearedCookies: [],
  status(code) {
    this.statusCode = code;
    return this;
  },
  cookie(name, value, options) {
    this.cookies.push({ name, value, options });
    return this;
  },
  clearCookie(name, options) {
    this.clearedCookies.push({ name, options });
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("login issues an HttpOnly cookie without returning the JWT in JSON", async () => {
  await withEnv({ JWT_SECRET: "test-secret", JWT_EXPIRE: "1h", NODE_ENV: "production" }, async () => {
    const originalFindOne = Admin.findOne;
    const admin = {
      _id: "admin-123",
      email: "staff@example.com",
      name: "Staff",
      role: "admin",
      restaurantId: "restaurant-1",
      isActive: true,
      comparePassword: async (password) => password === "correct-password",
    };
    Admin.findOne = async () => admin;
    const res = mockResponse();

    try {
      await authController.login({ body: { email: admin.email, password: "correct-password" } }, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(Object.prototype.hasOwnProperty.call(res.body, "token"), false);
      assert.equal(res.cookies.length, 1);
      assert.equal(res.cookies[0].name, "crm_token");
      assert.equal(res.cookies[0].options.httpOnly, true);
      assert.equal(res.cookies[0].options.secure, true);
      assert.equal(res.cookies[0].options.sameSite, "none");
      assert.equal(res.cookies[0].options.maxAge, 60 * 60 * 1000);
      assert.equal(jwt.verify(res.cookies[0].value, "test-secret").id, admin._id);
    } finally {
      Admin.findOne = originalFindOne;
    }
  });
});

test("authentication middleware accepts the HttpOnly session cookie", async () => {
  await withEnv({ JWT_SECRET: "test-secret" }, async () => {
    const originalFindById = Admin.findById;
    const admin = { _id: "admin-123", email: "staff@example.com", restaurantId: "restaurant-1" };
    Admin.findById = () => ({ select: async () => admin });
    const req = {
      cookies: {
        crm_token: jwt.sign({
          id: admin._id,
          email: admin.email,
          restaurantId: admin.restaurantId,
        }, "test-secret", { expiresIn: "1h" }),
      },
      headers: {},
      originalUrl: "/api/bookings",
    };
    const res = mockResponse();
    let nextCalled = false;

    try {
      await auth(req, res, () => { nextCalled = true; });
      assert.equal(nextCalled, true);
      assert.equal(req.admin, admin);
      assert.equal(req.restaurantId, admin.restaurantId);
    } finally {
      Admin.findById = originalFindById;
    }
  });
});

test("authentication middleware rejects legacy Authorization bearer tokens", async () => {
  const res = mockResponse();
  let nextCalled = false;
  await auth({
    cookies: {},
    headers: { authorization: "Bearer legacy-token" },
    originalUrl: "/api/bookings",
  }, res, () => { nextCalled = true; });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Authentication required");
});

test("cookie-authenticated state-changing requests require an allowed origin", () => {
  const invoke = ({ method = "POST", path = "/api/bookings", origin, cookies = {} } = {}) => {
    const req = { method, path, cookies, get: () => origin };
    const res = mockResponse();
    let nextCalled = false;
    csrfOrigin(req, res, () => { nextCalled = true; });
    return { res, nextCalled };
  };

  assert.equal(invoke({
    origin: "https://hotelcrmfrontend.vercel.app",
    cookies: { crm_token: "session" },
  }).nextCalled, true);
  assert.equal(invoke({
    origin: "https://attacker.example",
    cookies: { crm_token: "session" },
  }).res.statusCode, 403);
  assert.equal(invoke({
    path: "/api/auth/login",
    origin: "https://attacker.example",
  }).res.statusCode, 403);
  assert.equal(invoke({ origin: "https://attacker.example" }).nextCalled, true);
  assert.equal(invoke({ cookies: { crm_token: "session" } }).res.statusCode, 403);
  assert.equal(invoke({ method: "GET", cookies: { crm_token: "session" } }).nextCalled, true);
  assert.equal(invoke().nextCalled, true);
});

test("logout clears the authentication cookie", async () => {
  await withEnv({ NODE_ENV: "production" }, async () => {
    const res = mockResponse();
    await authController.logout({ admin: { email: "staff@example.com" } }, res);
    assert.deepEqual(res.clearedCookies, [{
      name: "crm_token",
      options: { httpOnly: true, secure: true, sameSite: "none", path: "/" },
    }]);
  });
});
