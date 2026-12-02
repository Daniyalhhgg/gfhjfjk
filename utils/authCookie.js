const AUTH_COOKIE_NAME = "crm_token";

const getCookieAttributes = () => {
  const secure = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? "none" : "lax",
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
