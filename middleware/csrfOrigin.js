const { isAllowedOrigin } = require("../config/allowedOrigins");
const { AUTH_COOKIE_NAME } = require("../utils/authCookie");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const AUTH_ENTRYPOINTS = new Set(["/api/auth/login", "/api/auth/register"]);

module.exports = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get("origin");
  const hasSessionCookie = Boolean(req.cookies?.[AUTH_COOKIE_NAME]);
  const path = req.path || req.originalUrl?.split("?")[0];

  if (!hasSessionCookie && !AUTH_ENTRYPOINTS.has(path)) return next();
  if (!origin) {
    if (hasSessionCookie) {
      return res.status(403).json({ success: false, message: "Origin is required for cookie-authenticated requests." });
    }
    return next();
  }

  if (!isAllowedOrigin(origin)) {
    return res.status(403).json({ success: false, message: "Request origin is not allowed." });
  }

  return next();
};
