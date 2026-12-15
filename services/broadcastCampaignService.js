const axios = require("axios");
const { CUSTOMER_INBOUND_FILTER } = require("../utils/inboundChat");
const BroadcastCampaign = require("../models/BroadcastCampaign");
const BroadcastRecipient = require("../models/BroadcastRecipient");
const BroadcastSchedule = require("../models/BroadcastSchedule");
const CustomerProfile = require("../models/CustomerProfile");
const CustomerLanguage = require("../models/CustomerLanguage");
const Chat = require("../models/Chat");
const AppError = require("../errors/AppError");
const { describe } = require("../errors/catalog");
const { getSegment } = require("./broadcastAudience");
const { getBroadcastSettings } = require("./broadcastSettings");
const { deliverRecipient, initialParts, MEDIA_ORDER, mediaUrlsOf } = require("./broadcastDelivery");
const { pickTemplate } = require("./whatsappTemplates");
const { normalizeWhatsAppPhone } = require("../utils/phoneNumber");
const defaults = require("../config/broadcastDefaults");
const { recordError } = require("./errorEvents");
const logger = require("../utils/logger");

// Campaigns that run on the server (steps P7.2, P7.3, P7.4 and P7.7). A campaign is saved with one row per customer, a worker
// sends them in small batches, and progress is saved as it goes, so closing the browser or restarting the server loses nothing.

const HOUR_MS = 60 * 60 * 1000;
const WARNING_PHONE_LIMIT = 50;
const FINISHED = ["completed", "failed", "cancelled"];

const invalid = (message) => new AppError("VALIDATION_FAILED", { message });

// ---- Input ----
const normalizeInput = (body, settings) => {
  const message = String(body.message || "").trim();
  const media = {
    imageUrl: String(body.imageUrl || "").trim(),
    videoUrl: String(body.videoUrl || "").trim(),
    audioUrl: String(body.audioUrl || body.voiceUrl || "").trim(),
    documentUrl: String(body.documentUrl || "").trim(),
  };
  const category = String(body.category || "").trim();
  if (!category) throw invalid("A customer-interest category is required; broadcasts cannot target everyone.");
  if (!message && !Object.values(media).some(Boolean)) throw invalid("Enter a message or attach at least one media file.");
  if (message.length > settings.textMaxLength) throw invalid(`WhatsApp campaign text must be ${settings.textMaxLength} characters or fewer.`);
  if (Object.values(media).some((url) => url && !/^https:\/\/\S+$/i.test(url))) throw invalid("Picture, video, voice and document links must use HTTPS.");
  return { category, item: String(body.item || "").trim(), message, media };
};

// ---- Who is skipped ----
const skipReasons = async (restaurantId, phones) => {
  const profiles = await CustomerProfile.find({ restaurantId, phone: { $in: phones } }).select("phone doNotContact marketingConsent").lean();
  const reasons = new Map();
  for (const profile of profiles) {
    if (profile.doNotContact) reasons.set(profile.phone, "do_not_contact");
    else if (profile.marketingConsent && profile.marketingConsent.value === false && profile.marketingConsent.at) reasons.set(profile.phone, "consent_withdrawn");
  }
  return reasons;
};

// Customers who wrote to the hotel since `cutoff`: only they can still get free messages.
const inWindowPhones = async (restaurantId, cutoff) => {
  const rows = await Chat.find({ restaurantId, ...CUSTOMER_INBOUND_FILTER, createdAt: { $gte: cutoff } }).select("customerPhone").lean();
  return new Set(rows.map((row) => normalizeWhatsAppPhone(row.customerPhone)));
};

// ---- Pre-flight: warns, never blocks ----
const probeMedia = async (url) => {
  const response = await axios.head(url, { timeout: 5000, maxRedirects: 3, validateStatus: () => true });
  return { status: response.status, type: String(response.headers["content-type"] || ""), bytes: Number(response.headers["content-length"] || 0) };
};

const EXPECTED_TYPE = { image: /^image\//, video: /^video\//, audio: /^audio\//, document: /./ };

const preflight = async ({ campaign, recipients, settings, probe = probeMedia, pick = pickTemplate }) => {
  const warnings = [];
  const outside = recipients.filter((recipient) => recipient.status !== "skipped" && !recipient.inWindow);
  const urls = mediaUrlsOf(campaign);
  const phones = (list) => list.map((recipient) => recipient.phone).slice(0, WARNING_PHONE_LIMIT);

  for (const type of MEDIA_ORDER.filter((entry) => urls[entry])) {
    if (!urls[type]) continue;
    try {
      const result = await probe(urls[type]);
      const limitMb = settings.mediaMaxMb[type];
      if (result.status >= 400) warnings.push({ code: "WA_MEDIA_INVALID", text: `The ${type} link could not be opened (status ${result.status}).`, phones: [] });
      else if (!EXPECTED_TYPE[type].test(result.type)) warnings.push({ code: "WA_MEDIA_INVALID", text: `The ${type} link is not a ${type} file (${result.type || "unknown type"}).`, phones: [] });
      else if (limitMb && result.bytes > limitMb * 1024 * 1024) warnings.push({ code: "WA_MEDIA_INVALID", text: `The ${type} file is larger than ${limitMb} MB.`, phones: [] });
    } catch (error) {
      warnings.push({ code: "WA_MEDIA_INVALID", text: `The ${type} link could not be reached.`, phones: [] });
    }
  }
  if (outside.length) {
    const needed = [["none", campaign.message ? "text" : ""], ...MEDIA_ORDER.filter((type) => urls[type] && type !== "audio").map((type) => [type, type])];
    for (const [header, label] of needed) {
      if (!label) continue;
      const template = await pick({ restaurantId: campaign.restaurantId, purpose: "broadcast", headerType: header, language: "en" });
      if (!template) warnings.push({ code: "WA_TEMPLATE_MISSING", text: `No approved ${label} template: ${outside.length} customers outside the 24-hour window cannot get the ${label} part${label === "text" ? "" : " (the text template is used instead)"}.`, phones: phones(outside) });
    }
    if (urls.audio) warnings.push({ code: "WA_OUTSIDE_24H", text: `${outside.length} customers are outside the 24-hour window and cannot get the voice note.`, phones: phones(outside) });
  }
  return warnings;
};

// ---- Creating ----
const createCampaign = async ({ restaurantId, adminId = null, body, source = "manual", scheduleId = null, probe, pick, io = null, segment = getSegment }) => {
  const settings = await getBroadcastSettings(restaurantId);
  const input = normalizeInput(body, settings);
  const { customers } = await segment(restaurantId, input.category, input.item);
  if (!customers.length) return null;

  const reasons = await skipReasons(restaurantId, customers.map((customer) => customer.phone));
  const cutoff = Date.now() - settings.windowHours * HOUR_MS;
  const campaign = await BroadcastCampaign.create({
    restaurantId, createdBy: adminId, source, scheduleId, category: input.category, item: input.item, message: input.message, media: input.media,
    status: "queued", counts: { total: customers.length },
  });
  const parts = initialParts(campaign);
  const recipients = customers.map((customer) => ({
    campaignId: campaign._id, restaurantId, phone: customer.phone, name: customer.name || "",
    inWindow: Boolean(customer.latestInboundAt && customer.latestInboundAt.getTime() >= cutoff),
    status: reasons.has(customer.phone) ? "skipped" : "pending", skipReason: reasons.get(customer.phone) || "",
    parts: reasons.has(customer.phone) ? [] : parts.map((part) => ({ ...part })),
  }));
  await BroadcastRecipient.insertMany(recipients);
  const skipped = recipients.filter((recipient) => recipient.status === "skipped").length;
  campaign.counts.skipped = skipped;
  campaign.counts.pending = customers.length - skipped;
  campaign.warnings = await preflight({ campaign, recipients, settings, probe, pick });
  await campaign.save();
  if (io) io.to("chat-admins").emit("broadcast:created", { campaignId: String(campaign._id), counts: campaign.counts });
  return campaign;
};

// Sends only the parts that failed in an earlier campaign, to the customers they failed for.
const resendFailed = async ({ restaurantId, adminId, campaignId, io = null }) => {
  const old = await BroadcastCampaign.findOne({ _id: campaignId, restaurantId });
  if (!old) throw new AppError("NOT_FOUND");
  if (!FINISHED.includes(old.status)) throw new AppError("BROADCAST_NOT_RUNNABLE", { message: "Wait until this campaign has finished before resending." });
  const rows = await BroadcastRecipient.find({ campaignId: old._id, status: { $in: ["failed", "partial"] } }).lean();
  const retryable = rows
    .map((row) => ({ row, parts: row.parts.filter((part) => ["failed", "skipped"].includes(part.status)) }))
    .filter((entry) => entry.parts.length);
  if (!retryable.length) throw invalid("There is nothing to resend: no message part failed.");

  const settings = await getBroadcastSettings(restaurantId);
  const cutoff = new Date(Date.now() - settings.windowHours * HOUR_MS);
  const open = await inWindowPhones(restaurantId, cutoff);
  const campaign = await BroadcastCampaign.create({
    restaurantId, createdBy: adminId, source: "resend", resendOf: old._id, scheduleId: old.scheduleId, category: old.category, item: old.item, message: old.message,
    media: old.media.toObject ? old.media.toObject() : old.media, status: "queued", counts: { total: retryable.length, pending: retryable.length },
  });
  await BroadcastRecipient.insertMany(retryable.map(({ row, parts }) => ({
    campaignId: campaign._id, restaurantId, phone: row.phone, name: row.name,
    inWindow: open.has(row.phone),
    status: "pending", parts: parts.map((part) => ({ type: part.type, status: "pending" })),
  })));
  if (io) io.to("chat-admins").emit("broadcast:created", { campaignId: String(campaign._id), counts: campaign.counts });
  return campaign;
};

const cancelCampaign = async (restaurantId, campaignId) => {
  const campaign = await BroadcastCampaign.findOneAndUpdate(
    { _id: campaignId, restaurantId, status: { $in: ["queued", "running"] } },
    { $set: { status: "cancelled", finishedAt: new Date(), lockExpiresAt: null } },
    { returnDocument: "after" },
  );
  if (!campaign) throw new AppError("BROADCAST_NOT_RUNNABLE", { message: "Only a waiting or running campaign can be stopped." });
  return campaign;
};

// ---- Worker ----
const partCounterKey = (status) => ({ sent: "sent", fell_back: "fellBack", failed: "failed", skipped: "skipped" }[status] || null);

const countsFor = (recipient) => {
  const inc = {};
  inc["counts.pending"] = -1;
  inc[`counts.${recipient.status}`] = 1;
  const failureCodes = {};
  for (const part of recipient.parts) {
    const key = partCounterKey(part.status);
    if (key && part.type) inc[`parts.${part.type}.${key}`] = (inc[`parts.${part.type}.${key}`] || 0) + 1;
    if (["failed", "skipped", "fell_back"].includes(part.status) && part.errorCode) failureCodes[part.errorCode] = (failureCodes[part.errorCode] || 0) + 1;
  }
  Object.entries(failureCodes).forEach(([code, count]) => { inc[`errorsByCode.${code}`] = count; });
  return inc;
};

const claimNext = async (now = new Date(), leaseMinutes = 30) => BroadcastCampaign.findOneAndUpdate({
  $or: [{ status: "queued" }, { status: "running", lockExpiresAt: { $lte: now } }],
}, { $set: { status: "running", lockExpiresAt: new Date(now.getTime() + leaseMinutes * 60 * 1000), startedAt: now } }, { returnDocument: "after", sort: { createdAt: 1 } });

const languagesFor = async (restaurantId, phones) => {
  const rows = await CustomerLanguage.find({ restaurantId, phone: { $in: phones } }).select("phone language").lean();
  return new Map(rows.map((row) => [row.phone, row.language]));
};

const emitProgress = (io, campaign) => {
  if (!io) return;
  io.to("chat-admins").emit("broadcast:progress", { campaignId: String(campaign._id), status: campaign.status, counts: campaign.counts, parts: campaign.parts });
};

// Processes one claimed campaign until nothing is pending, it is stopped, or its lease would run out.
const runCampaign = async (campaign, { io = null, send, wait, pick, sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) => {
  const settings = await getBroadcastSettings(campaign.restaurantId);
  for (;;) {
    const current = await BroadcastCampaign.findById(campaign._id).select("status").lean();
    if (!current || current.status !== "running") return null; // stopped by staff
    const batch = await BroadcastRecipient.find({ campaignId: campaign._id, status: "pending" }).limit(settings.batchSize);
    if (!batch.length) break;
    const languages = await languagesFor(campaign.restaurantId, batch.map((recipient) => recipient.phone));
    for (const recipient of batch) {
      try {
        await deliverRecipient({ campaign, recipient, settings, language: languages.get(recipient.phone) || "en", io, send, wait, pick });
      } catch (error) {
        // Nothing here may stop the campaign: record the customer as failed and go on.
        logger.error(`[Broadcast] Unexpected error for one recipient in campaign ${campaign._id}: ${error.message}`);
        recipient.parts.forEach((part) => { if (part.status === "pending") { part.status = "failed"; part.errorCode = "WA_SEND_FAILED"; } });
        recipient.status = recipient.parts.some((part) => part.status === "sent") ? "partial" : "failed";
      }
      await recipient.save();
      await BroadcastCampaign.updateOne({ _id: campaign._id }, { $inc: countsFor(recipient), $set: { lockExpiresAt: new Date(Date.now() + settings.leaseMinutes * 60 * 1000) } });
      if (settings.sendDelayMs) await sleepFn(settings.sendDelayMs);
    }
    emitProgress(io, await BroadcastCampaign.findById(campaign._id).lean());
  }
  return finish(campaign._id, io);
};

// Closes a campaign: final status, one Error Log entry per code, one bell notification, and the schedule's last result.
const finish = async (campaignId, io = null) => {
  const campaign = await BroadcastCampaign.findOneAndUpdate({ _id: campaignId, status: "running" }, { $set: { finishedAt: new Date(), lockExpiresAt: null } }, { returnDocument: "after" });
  if (!campaign) return null;
  const { sent, partial, failed, skipped } = campaign.counts;
  campaign.status = sent + partial === 0 && failed > 0 ? "failed" : "completed";
  const codes = Object.fromEntries(campaign.errorsByCode || []);
  if (campaign.status === "failed") {
    const [top] = Object.entries(codes).sort((a, b) => b[1] - a[1]);
    campaign.lastError = top ? describe(top[0]).message : "Every message failed.";
  }
  await campaign.save();

  Object.entries(codes).forEach(([code, count]) => recordError({
    code, restaurantId: campaign.restaurantId, source: "broadcast", severity: describe(code).severity,
    detail: `${count} message parts in the ${campaign.category} campaign`, context: { campaignId: String(campaign._id), count },
  }));

  if (failed + partial > 0) {
    try {
      const { publishDashboardNotification } = require("./dashboardNotificationService");
      await publishDashboardNotification({ app: { get: () => io } }, {
        restaurantId: campaign.restaurantId, sourceKey: `broadcast:${campaign._id}`, type: "broadcast_failed",
        title: "Broadcast had failed messages",
        message: `${campaign.category}: ${failed} failed, ${partial} partly sent, ${sent} fully sent. Open Broadcast to resend the failed ones.`,
        entityType: "broadcast", entityId: String(campaign._id),
      });
    } catch (error) {
      logger.warn(`[Broadcast] Could not create the notification for campaign ${campaign._id}: ${error.message}`);
    }
  }
  if (campaign.scheduleId) {
    await BroadcastSchedule.updateOne({ _id: campaign.scheduleId }, { $set: {
      lastResult: `${sent} sent · ${failed} failed${partial ? ` · ${partial} partial` : ""}${skipped ? ` · ${skipped} skipped` : ""}`,
      lastError: campaign.status === "failed" ? campaign.lastError : "",
    } });
  }
  emitProgress(io, campaign.toObject());
  if (io) io.to("chat-admins").emit("broadcast:finished", { campaignId: String(campaign._id), status: campaign.status, counts: campaign.counts });
  return campaign;
};

const processNextCampaign = async (options = {}) => {
  const claimed = await claimNext(new Date(), defaults.leaseMinutes);
  if (!claimed) return false;
  try {
    await runCampaign(claimed, options);
  } catch (error) {
    logger.error(`[Broadcast] Campaign ${claimed._id} stopped by an error: ${error.message}`);
    await BroadcastCampaign.updateOne({ _id: claimed._id, status: "running" }, { $set: { lockExpiresAt: new Date(Date.now() - 1000), lastError: String(error.message).slice(0, 500) } });
  }
  return true;
};

// ---- Reading ----
const failureGroups = async (campaignId, { perGroup = 50 } = {}) => {
  const rows = await BroadcastRecipient.find({ campaignId, status: { $in: ["failed", "partial"] } }).select("phone name parts").lean();
  const groups = new Map();
  for (const row of rows) {
    for (const part of row.parts) {
      if (!["failed", "skipped", "fell_back"].includes(part.status) || !part.errorCode) continue;
      const key = `${part.errorCode}|${part.type}|${part.status}`;
      if (!groups.has(key)) groups.set(key, { code: part.errorCode, part: part.type, outcome: part.status, count: 0, detail: part.detail || "", recipients: [] });
      const group = groups.get(key);
      group.count += 1;
      if (group.recipients.length < perGroup) group.recipients.push({ phone: row.phone, name: row.name });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).map((group) => {
    const known = describe(group.code);
    return { ...group, message: known.message, action: known.actionKey, severity: known.severity };
  });
};

const getCampaign = async (restaurantId, id) => {
  const campaign = await BroadcastCampaign.findOne({ _id: id, restaurantId }).lean();
  if (!campaign) throw new AppError("NOT_FOUND");
  return { ...campaign, errorsByCode: Object.fromEntries(Object.entries(campaign.errorsByCode || {})), failures: await failureGroups(campaign._id) };
};

const listCampaigns = async (restaurantId, { limit = 30, before } = {}) => {
  const filter = { restaurantId, ...(before ? { createdAt: { $lt: new Date(before) } } : {}) };
  return BroadcastCampaign.find(filter).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, Number(limit) || 30))).lean();
};

const failedRows = async (restaurantId, id) => {
  const campaign = await BroadcastCampaign.findOne({ _id: id, restaurantId }).select("_id").lean();
  if (!campaign) throw new AppError("NOT_FOUND");
  const rows = await BroadcastRecipient.find({ campaignId: id, status: { $in: ["failed", "partial", "skipped"] } }).select("phone name status skipReason parts").lean();
  return rows.flatMap((row) => {
    const bad = row.parts.filter((part) => ["failed", "skipped", "fell_back"].includes(part.status));
    if (!bad.length) return [{ phone: row.phone, name: row.name, part: "", result: row.status, code: row.skipReason, detail: "" }];
    return bad.map((part) => ({ phone: row.phone, name: row.name, part: part.type, result: part.status, code: part.errorCode, detail: part.detail }));
  });
};

module.exports = {
  createCampaign, resendFailed, cancelCampaign, processNextCampaign, runCampaign, finish, claimNext,
  getCampaign, listCampaigns, failureGroups, failedRows, preflight, normalizeInput, skipReasons, countsFor,
};
