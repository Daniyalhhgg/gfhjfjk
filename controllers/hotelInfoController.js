const Setting = require("../models/Setting");
const logger = require("../utils/logger");

const { DEFAULT_RESTAURANT_ID: DEFAULT_RESTAURANT } = require("../config/tenant");
const { getHotel, clearHotelCache, isValidTimezone } = require("../services/hotelConfig");

const normalizeHotelSettings = (body) => {
  const text = (key, max) => String(body[key] ?? "").trim().slice(0, max);
  const value = {
    name: text("name", 120),
    logoUrl: text("logoUrl", 2000),
    timezone: text("timezone", 80),
    currency: text("currency", 10).toUpperCase(),
    currencySymbol: text("currencySymbol", 10),
    locale: text("locale", 20),
    defaultLanguage: text("defaultLanguage", 20),
    brandColor: text("brandColor", 7),
  };
  if (value.timezone && !isValidTimezone(value.timezone)) return { error: "Enter a valid timezone, for example Europe/London." };
  if (value.currency && !/^[A-Z]{3}$/.test(value.currency)) return { error: "Currency must be a 3-letter code such as USD." };
  if (value.locale) {
    try { new Intl.NumberFormat(value.locale); } catch { return { error: "Enter a valid locale, for example en-GB." }; }
  }
  if (value.defaultLanguage && !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(value.defaultLanguage)) return { error: "Enter a valid language code, for example en or ur." };
  if (value.brandColor && !/^#[0-9a-fA-F]{6}$/.test(value.brandColor)) return { error: "Brand colour must look like #1a2b3c." };
  if (value.logoUrl) {
    try {
      const parsed = new URL(value.logoUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Unsupported protocol");
    } catch {
      return { error: "Logo must be a link beginning with http:// or https://." };
    }
  }
  return { value };
};

exports.getHotelSettings = async (req, res) => {
  try {
    const setting = await Setting.findOne({ restaurantId: req.admin.restaurantId }).select("hotel").lean();
    res.json({
      success: true,
      data: { stored: setting?.hotel || {}, effective: await getHotel(req.admin.restaurantId) },
    });
  } catch (error) {
    logger.error("Could not load hotel settings:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.saveHotelSettings = async (req, res) => {
  try {
    const parsed = normalizeHotelSettings(req.body || {});
    if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
    const setting = await Setting.findOneAndUpdate(
      { restaurantId: req.admin.restaurantId },
      {
        $set: { hotel: { ...parsed.value, updatedAt: new Date(), updatedBy: req.admin.name || req.admin.email || "CRM staff" } },
        $setOnInsert: { restaurantId: req.admin.restaurantId },
      },
      { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true },
    ).select("hotel").lean();
    clearHotelCache(req.admin.restaurantId);
    res.json({ success: true, data: { stored: setting.hotel, effective: await getHotel(req.admin.restaurantId) } });
  } catch (error) {
    logger.error("Could not save hotel settings:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

const normalizeHotelInfo = (body) => {
  const address = String(body.address ?? "").trim();
  const mapUrl = String(body.mapUrl ?? "").trim();
  if (address.length > 1000) return { error: "Address must be 1000 characters or fewer." };
  if (mapUrl.length > 2000) return { error: "Google Maps link must be 2000 characters or fewer." };
  if (mapUrl) {
    try {
      const parsed = new URL(mapUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Unsupported protocol");
    } catch {
      return { error: "Enter a valid Google Maps link beginning with http:// or https://." };
    }
  }
  return { value: { address, mapUrl } };
};

exports.getHotelInfo = async (req, res) => {
  try {
    const setting = await Setting.findOne({ restaurantId: req.admin.restaurantId })
      .select("hotelInfo")
      .lean();
    res.json({
      success: true,
      data: {
        address: setting?.hotelInfo?.address || "",
        mapUrl: setting?.hotelInfo?.mapUrl || "",
        updatedAt: setting?.hotelInfo?.updatedAt || null,
        updatedBy: setting?.hotelInfo?.updatedBy || "",
      },
    });
  } catch (error) {
    logger.error("Could not load hotel information:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.saveHotelInfo = async (req, res) => {
  try {
    const parsed = normalizeHotelInfo(req.body || {});
    if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
    const setting = await Setting.findOneAndUpdate(
      { restaurantId: req.admin.restaurantId },
      {
        $set: {
          hotelInfo: {
            ...parsed.value,
            updatedAt: new Date(),
            updatedBy: req.admin.name || req.admin.email || "CRM staff",
          },
        },
        $setOnInsert: { restaurantId: req.admin.restaurantId },
      },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
    ).select("hotelInfo").lean();
    res.json({ success: true, data: setting.hotelInfo });
  } catch (error) {
    logger.error("Could not save hotel information:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getPublicHotelInfo = async (req, res) => {
  try {
    const restaurantId = req.restaurantId || DEFAULT_RESTAURANT;
    if (!restaurantId || restaurantId.length > 100) {
      return res.status(400).json({ success: false, message: "A valid restaurantId is required." });
    }
    const setting = await Setting.findOne({ restaurantId }).select("hotelInfo").lean();
    res.json({
      success: true,
      data: {
        address: setting?.hotelInfo?.address || "",
        mapUrl: setting?.hotelInfo?.mapUrl || "",
        hotel: await getHotel(restaurantId),
      },
    });
  } catch (error) {
    logger.error("Could not load hotel information for WhatsApp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};
