const AUTH_COOKIE_NAME = "crm_token";

const SAME_SITE_VALUES = new Set(["lax", "strict", "none"]);

// AUTH_COOKIE_SAMESITE: "lax" (recommended when the CRM and the API share the parent domain,
// for example dgates.upsellerai.com and api.upsellerai.com), "strict", or "none" (frontend on another site).
// When it is not set, production keeps "none" and other environments use "lax".
const getSameSite = (secure) => {
  const configured = String(process.env.AUTH_COOKIE_SAMESITE || "").trim().toLowerCase();
  if (SAME_SITE_VALUES.has(configured)) return configured;
  return secure ? "none" : "lax";
};

const getCookieAttributes = () => {
  const secure = process.env.NODE_ENV === "production";
  const sameSite = getSameSite(secure);
  return {
    httpOnly: true,
    // Browsers reject SameSite=None cookies that are not Secure.
    secure: secure || sameSite === "none",
    sameSite,
    path: "/",
  };
};

const getMaxAge = () => {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w|y)$/i.exec(process.env.JWT_EXPIRE || "7d");
  if (!match) return undefined;
  const units = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000, y: 31536000000 };
  return Math.floor(Number(match[1]) * units[match[2].toLowerCase()]);
};

const setAuthCookie = (res, token) => {
  const maxAge = getMaxAge();
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...getCookieAttributes(),
    ...(maxAge ? { maxAge } : {}),
  });
};

const clearAuthCookie = (res) => {
  res.clearCookie(AUTH_COOKIE_NAME, getCookieAttributes());
};

module.exports = { AUTH_COOKIE_NAME, setAuthCookie, clearAuthCookie };
