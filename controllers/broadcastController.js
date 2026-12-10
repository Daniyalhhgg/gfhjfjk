const logger = require("../utils/logger");
const AppError = require("../errors/AppError");
const { getSegment, loadAudienceData, matchesAudience, getMenuLeadContact } = require("../services/broadcastAudience");
const { getBroadcastSettings } = require("../services/broadcastSettings");
const { createCampaign } = require("../services/broadcastCampaignService");
const { pickTemplate } = require("../services/whatsappTemplates");

const HOUR_MS = 60 * 60 * 1000;
const MEDIA_HEADERS = ["image", "video", "document"];

// Which templates exist for campaigns, so the page can tell staff what a customer outside the 24-hour window will get.
const templateAvailability = async (restaurantId) => {
  const text = await pickTemplate({ restaurantId, purpose: "broadcast", headerType: "none", language: "en" });
  const media = {};
  for (const header of MEDIA_HEADERS) media[header] = Boolean(await pickTemplate({ restaurantId, purpose: "broadcast", headerType: header, language: "en" }));
  return { templateConfigured: Boolean(text), mediaTemplates: media };
};

exports.validateBroadcastScheduleCampaign = async (restaurantId, campaign) => {
  const { customers } = await getSegment(restaurantId, campaign.category, campaign.item);
  return { total: customers.length };
};

exports.getBroadcastAudiences = async (req, res, next) => {
  try {
    const restaurantId = req.admin.restaurantId;
    const category = String(req.query.category || "").trim();
    const item = String(req.query.item || "").trim();
    if (!category && req.query.includeContacts === "true") {
      const { customers, categories, aliasesByName } = await loadAudienceData(restaurantId);
      const menuAudiences = categories.map((entry) => ({
        category: entry.name,
        contacts: customers
          .filter((customer) => matchesAudience(customer, entry.name, "", aliasesByName))
          .map((customer) => getMenuLeadContact(customer, entry.name, aliasesByName))
          .sort((a, b) => b.questions - a.questions || (b.lastAskedAt?.getTime() || 0) - (a.lastAskedAt?.getTime() || 0)),
      }));
      return res.json({ success: true, categories, menuAudiences, generatedAt: new Date().toISOString() });
    }
    const { customers, categories } = await getSegment(restaurantId, category, item);
    const settings = await getBroadcastSettings(restaurantId);
    const cutoff = Date.now() - settings.windowHours * HOUR_MS;
    const openWindow = customers.filter((customer) => customer.latestInboundAt && customer.latestInboundAt.getTime() >= cutoff).length;
    return res.json({
      success: true,
      categories,
      audience: { total: customers.length, openWindow, templateRequired: customers.length - openWindow, ...(await templateAvailability(restaurantId)), limits: { textMaxLength: settings.textMaxLength, mediaMaxMb: settings.mediaMaxMb } },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    logger.error("getBroadcastAudiences error:", error.message);
    return next(error);
  }
};

// Starts a campaign. The sending happens on the server after this answer, so the page never waits for it (step P7.2).
// The answer keeps the old `results` shape (all zero at first) so a page that has not been updated yet still works.
exports.broadcastMessage = async (req, res, next) => {
  try {
    if (req.body.consentConfirmed !== true) throw new AppError("VALIDATION_FAILED", { message: "Confirm that the selected customers have opted in to receive WhatsApp offers." });
    const campaign = await createCampaign({
      restaurantId: req.admin.restaurantId, adminId: req.admin._id, body: req.body, source: "manual",
      io: req.app && req.app.get ? req.app.get("io") : null,
    });
    if (!campaign) return res.json({ success: true, message: "No matching customer interests were found.", results: { total: 0, sent: 0, failed: 0, errors: [] } });
    return res.status(202).json({
      success: true,
      message: `Campaign started for ${campaign.counts.total} customers.`,
      campaign: { id: String(campaign._id), status: campaign.status, counts: campaign.counts, warnings: campaign.warnings },
      results: { total: campaign.counts.total, sent: 0, failed: 0, partial: 0, messagesSent: 0, errors: [] },
    });
  } catch (error) {
    logger.error("broadcastMessage error:", error.message);
    return next(error);
  }
};
