const Setting = require("../models/Setting");
const logger = require("../utils/logger");
const { sendCaughtError } = require("../middleware/safeErrors");
const defaultConfig = require("../config/defaultAgentPrompt.json");
const { getBookingPaymentPolicy } = require("../services/bookingPaymentPolicy");
const { PLACEHOLDERS, unknownPlaceholders, fillPrompt, loadPromptValues, buildLiveFactsBlock, isLegacyDefault } = require("../services/promptTemplate");
const { getHotel } = require("../services/hotelConfig");
const agentTeam = require("../services/agentTeam");
const { buildBrief } = require("../services/customerBrief");
const { offersBlock, draftBlock, welcomeBlock } = require("../services/promptContext");
const defaultPrompt = defaultConfig.prompt;
const DEFAULT_VERSION = Number(defaultConfig.version) || 1;
// Prompts stored before version 7 are replaced by a newer built-in prompt as before. From version 7 on, a prompt staff
// changed is never replaced; only an unchanged built-in prompt is upgraded (step P4.4).
const UNCONDITIONAL_UPGRADE_BELOW = 7;
const followUpDelayLabel = (minutes) => {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? "" : "s"}`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
};

const promptWithFollowUpTiming = (content, delayMinutes) => {
  const prompt = String(content || "");
  const timing = followUpDelayLabel(delayMinutes);
  return prompt
    .replace("exactly 24 hours after the timestamp", `after the live CRM-configured delay (${timing}) from the message timestamp`)
    .replace("The schedule is fixed at 24 elapsed hours;", `The live CRM Follow-up Reminders setting controls the delay (${timing});`)
    .replace("saying we will follow up in 24 hours", `stating that we will follow up in ${timing}, in the customer's language`);
};

const SERVICE_OFFER_INSTRUCTION = [
  "SERVICE-SPECIFIC OFFERS (authoritative):",
  "For an offer, discount, or deal question, identify the requested service from the latest message and relevant chat context.",
  "Use only offer and promotion details listed under that same service category in LIVE MENU FROM CRM, especially its activeOffers. Never borrow or combine an offer from another service category.",
  "If the customer asks only whether an offer is available, answer only with that service's current offer or say that none is active; do not repeat the full menu unless they ask for it.",
  "Present the matching service's offer title, discount, and description in the customer's language without changing its terms.",
  "If the service is unclear, ask which service they mean. If the matching service has no current offer configured, say so clearly and do not invent or substitute another service's offer.",
  "For a general request about offers across services, list each offer with its own service category clearly labelled.",
].join(" ");

const SERVICE_DETAILS_INSTRUCTION = [
  "SERVICE MENU DETAILS (authoritative):",
  "Infer what the customer wants from natural phrasing and relevant recent conversation, not exact keywords. Resolve short follow-ups such as 'kya hai?', 'kya milta hai?', 'isme kya hai?', 'dikhana', 'dikhao', and pronouns such as 'yeh', 'iska', or 'uski' using the latest relevant service context; do not make the customer repeat a service or request when context makes it clear.",
  "Fulfill the inferred intent directly: service/menu details mean the exact CRM details and configured media; an offer-only question means only that service's current offer; a specific file request means only that requested media type; a brief yes after your media offer means send the exact offered type. Ask a clarification only if the service or request is still genuinely ambiguous.",
  "When a customer asks about a named service, use only details from that exact category entry in LIVE MENU FROM CRM. Never combine, borrow, or substitute another category's menu text, prices, inclusions, packages, or offers.",
  "Send pictures or files only from that same exact CRM category. Never switch to a different category just because it has media. If the service is ambiguous (for example, only 'buffet' or only 'restaurant'), ask which service they mean before giving details or sending media.",
  "When a customer asks for service details, the workflow sends configured media automatically. Do not merely offer a file and wait for confirmation, and never say a file is being sent unless the workflow is handling that media request. Treat a short affirmative reply to your immediately preceding media offer as consent to send that offered media now.",
  "For Rooms, include one photo for each room type with its matching details by default; send every configured photo only when the customer explicitly asks for all room photos.",
  "If the exact category has no configured picture or file, say so plainly and do not claim that it was sent or that another team will send it.",
].join(" ");

const SERVICE_MEDIA_AND_BOOKING_INSTRUCTION = [
  "CRM SERVICE MEDIA (authoritative):",
  "Send service or menu photos and files only from the exact matching service category's current CRM menu/media. Never use a hard-coded, remembered, guessed, or other service's media. If the matching CRM menu has no requested picture, say it has not been added; never fall back to another category.",
  "CHILD-POLICY BOOKING FLOW (authoritative):",
  "Interpret child-count answers using the question and conversation context, including Roman Urdu variants such as 'Koi bhi nahi ha bacha' and 'Sab 5 year sy bary hau' when they clearly mean zero children under the configured age. Preserve total guests. Once the count is known, calculate and present the configured total and advance, then ask for confirmation of that priced quote. Never replace an answered child count with 'details are saved' or a promise that the team will contact the customer.",
  "BOOKING STATUS (authoritative):",
  "Create a booking only after the customer confirms the priced quote and all required details are known. After the workflow saves it, describe it as pending while payment or staff verification is still required. Never claim the booking is confirmed until the CRM/workflow reports that status.",
].join(" ");

const WELCOME_MENU_INSTRUCTION = [
  "WELCOME MENU REPLIES (authoritative):",
  "When your last message was the numbered welcome list and the customer answers with only a number, treat it as the option with that number in the list you sent.",
  "For the option to talk to the team, reply with ***HUMAN_HANDOFF*** only. For tracking a booking, use the live customer CRM booking context and say each booking's real status; if there is none, say so and offer to make one.",
].join(" ");

const BOOKING_CHANGE_INSTRUCTION = [
  "CHANGES TO A SAVED BOOKING (authoritative):",
  "When the customer asks to change a booking that is already saved in the live customer CRM booking context (for example a different guest count, date, time, service or special request), do not create a new booking, do not send booking JSON and do not say it is changed: staff change saved bookings.",
  "Reply with ***BOOKING_CHANGE*** followed by one short line in English for the staff, saying what to change from what to what and which booking, for example: ***BOOKING_CHANGE*** Guests 10 to 8 for the booking on 16 Dec at 5 PM. Write nothing else; the system sends the customer a reply in their language.",
  "If it is not clear which booking or what should change, ask one short question first. A change before the booking is saved is a change to the quote: handle it as usual. A yes, ok or confirm in answer to your own quote or question is never a change request.",
].join(" ");

const buildCustomerAgentIdentityInstruction = (agents) => {
  // The agent who owns the conversation duty is the bot's name. With no owner the bot signs as the hotel, never as an invented name.
  const owner = agentTeam.ownerOf(agents, "conversation");
  const assignedName = typeof owner?.name === "string" ? owner.name.trim() : "";
  const assignment = assignedName
    ? `The agent who owns the conversation duty is ${JSON.stringify(assignedName)}.`
    : "No agent owns the conversation duty yet; speak as the hotel team and do not invent a personal name.";
  return [
    "CUSTOMER-FACING BOT IDENTITY (authoritative):",
    assignment,
    assignedName
      ? `When a customer asks your name or who they are speaking with, identify yourself as ${JSON.stringify(assignedName)} in the customer's language. Use this identity for regular customer questions and bookings. Do not use another agent's name or invent a different name.`
      : "When a customer asks your name, say you are the hotel's assistant in the customer's language.",
    ...(agentTeam.teamSummary(agents) ? [`Team (who handles what; use it to answer "who handles my booking?"):\n${agentTeam.teamSummary(agents)}`] : []),
  ].join(" ");
};

// What the prompt carries from the brief (step P4.7). The bookings and payments the workflow already sends stay the
// authoritative source for numbers, so the brief holds what only the CRM knows: who the customer is, what staff
// promised them in human mode, what is still owed and the warnings. The conversation is cut short to keep the prompt small.
const PROMPT_BRIEF_MESSAGES = 10;
const briefForPrompt = (brief) => ({
  profile: brief.profile,
  awaitingPayment: (brief.awaitingPayment || []).map((line) => ({ service: line.service, status: line.status, paymentStatus: line.paymentStatus, paymentDeadlineAt: line.paymentDeadlineAt })),
  pendingReminders: brief.pendingReminders,
  staffNotes: brief.staffNotes,
  cautions: brief.cautions,
  recentConversation: (brief.recentConversation || []).slice(-PROMPT_BRIEF_MESSAGES),
});

// Context blocks appended after the template (step P4.13). The brief is added only when the caller names a customer.
const buildContextBlocks = ({ agents, brief = null, blocks = [] }) => [
  ...(agentTeam.teamSummary(agents) ? [`<agent_team>\n${agentTeam.teamSummary(agents)}\n</agent_team>`] : []),
  ...(brief ? [[
    "<customer_brief>",
    "What the CRM knows about this customer. Lines marked staff were written by a real person in human mode: keep those promises.",
    "For booking and payment numbers the live customer CRM booking context is authoritative; this block only says what is still open and what to be careful about.",
    JSON.stringify(briefForPrompt(brief)),
    "</customer_brief>",
  ].join("\n")] : []),
  ...blocks.filter(Boolean),
];

const buildLiveAgentPrompt = ({ content, delayMinutes, livePolicy, agents, values = null, brief = null, blocks = [] }) => [
  values ? fillPrompt(promptWithFollowUpTiming(content, delayMinutes), values) : promptWithFollowUpTiming(content, delayMinutes),
  ...(values ? [buildLiveFactsBlock(values)] : []),
  livePolicy,
  SERVICE_OFFER_INSTRUCTION,
  SERVICE_DETAILS_INSTRUCTION,
  SERVICE_MEDIA_AND_BOOKING_INSTRUCTION,
  buildCustomerAgentIdentityInstruction(agents),
  WELCOME_MENU_INSTRUCTION,
  BOOKING_CHANGE_INSTRUCTION,
  ...buildContextBlocks({ agents, brief, blocks }),
].join("\n\n");

const MAX_HISTORY = 20;
const MAX_PROMPT_LENGTH = 50000;

const adminName = (admin) => admin?.name || admin?.email || "Admin";

const getOrCreatePromptSettings = async (restaurantId) => {
  const setting = await Setting.findOneAndUpdate(
    { restaurantId },
    {
      $setOnInsert: {
        restaurantId,
        agentPrompt: {
          content: defaultPrompt,
          revision: 1,
          defaultVersion: DEFAULT_VERSION,
          updatedAt: new Date(),
          updatedBy: "System default",
          history: [],
        },
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );
  if (!setting.agentPrompt?.content?.trim()) {
    setting.agentPrompt = {
      content: defaultPrompt,
      revision: 1,
      defaultVersion: DEFAULT_VERSION,
      updatedAt: new Date(),
      updatedBy: "System default",
      history: setting.agentPrompt?.history || [],
    };
    await setting.save();
  } else if ((setting.agentPrompt.defaultVersion || 0) < DEFAULT_VERSION
    && ((setting.agentPrompt.defaultVersion || 0) < UNCONDITIONAL_UPGRADE_BELOW || isLegacyDefault(setting.agentPrompt.content))) {
    // An older prompt is still stored (for example the one from before this release).
    // Replace it once with the current built-in prompt and keep the old text in history so nothing is lost.
    const previous = setting.agentPrompt;
    const history = [...(previous.history || []), {
      revision: previous.revision || 1,
      content: previous.content,
      updatedAt: previous.updatedAt || setting.createdAt || new Date(),
      updatedBy: previous.updatedBy || "System default",
    }].slice(-MAX_HISTORY);
    setting.agentPrompt = {
      content: defaultPrompt,
      revision: (previous.revision || 1) + 1,
      defaultVersion: DEFAULT_VERSION,
      updatedAt: new Date(),
      updatedBy: `System upgrade (prompt v${DEFAULT_VERSION})`,
      history,
    };
    await setting.save();
    logger.debug(`AI prompt for ${restaurantId} upgraded to built-in version ${DEFAULT_VERSION}; the previous text is in history.`);
  }
  return setting;
};

exports.getAgentPrompt = async (req, res) => {
  try {
    const setting = await getOrCreatePromptSettings(req.admin.restaurantId);
    const promptData = setting.agentPrompt.toObject ? setting.agentPrompt.toObject() : setting.agentPrompt;
    const delayMinutes = Number(setting.followUpReminderDelayMinutes) || 1440;
    res.json({ success: true, data: { ...promptData, content: promptWithFollowUpTiming(setting.agentPrompt.content, delayMinutes), placeholders: PLACEHOLDERS } });
  } catch (error) {
    logger.error("getAgentPrompt error:", error);
    sendCaughtError(req, res, error);
  }
};

const saveAgentPrompt = async (req, res, content) => {
  try {
    if (typeof content !== "string" || !content.trim()) {
      return res.status(400).json({ success: false, message: "Prompt content is required and cannot be empty." });
    }
    if (content.length > MAX_PROMPT_LENGTH) {
      return res.status(400).json({ success: false, message: `Prompt content must be ${MAX_PROMPT_LENGTH} characters or fewer.` });
    }

    const unknown = unknownPlaceholders(content);
    if (unknown.length) {
      return res.status(400).json({ success: false, message: `Unknown placeholder: ${unknown.map((name) => `{{${name}}}`).join(", ")}. Use only ${PLACEHOLDERS.map((item) => `{{${item.name}}}`).join(", ")}.` });
    }
    const restaurantId = req.admin.restaurantId;
    const setting = await getOrCreatePromptSettings(restaurantId);
    const now = new Date();
    const history = [...(setting.agentPrompt.history || []), {
      revision: setting.agentPrompt.revision,
      content: setting.agentPrompt.content,
      updatedAt: setting.agentPrompt.updatedAt || setting.createdAt || now,
      updatedBy: setting.agentPrompt.updatedBy || "System default",
    }].slice(-MAX_HISTORY);
    setting.agentPrompt = {
      content: content.trim(),
      revision: setting.agentPrompt.revision + 1,
      defaultVersion: Math.max(setting.agentPrompt.defaultVersion || 0, DEFAULT_VERSION),
      updatedAt: now,
      updatedBy: adminName(req.admin),
      history,
    };
    await setting.save();
    res.json({ success: true, data: setting.agentPrompt });
  } catch (error) {
    logger.error("updateAgentPrompt error:", error);
    sendCaughtError(req, res, error);
  }
};

exports.updateAgentPrompt = async (req, res) => saveAgentPrompt(req, res, req.body?.content);

exports.resetAgentPrompt = async (req, res) => {
  return saveAgentPrompt(req, res, defaultPrompt);
};

exports.getPublicAgentPrompt = async (req, res) => {
  try {
    const restaurantId = req.restaurantId;
    if (!restaurantId || restaurantId.length > 100) {
      return res.status(400).json({ success: false, message: "A valid restaurantId is required." });
    }
    const setting = await getOrCreatePromptSettings(restaurantId);
    const delayMinutes = Number(setting.followUpReminderDelayMinutes) || 1440;
    const [policy, values, hotel] = await Promise.all([
      getBookingPaymentPolicy(restaurantId),
      loadPromptValues(restaurantId, { agents: setting.aiAgents, handoverStyle: setting.agentHandoverStyle, followUpLabel: followUpDelayLabel(delayMinutes) }),
      getHotel(restaurantId),
    ]);
    const actionText = {
      pending_alert: "If the deadline passes, keep the booking pending and alert CS.",
      auto_cancel: "If the deadline passes without proof under review, the booking is automatically cancelled.",
      no_action: "If the deadline passes, take no automatic action.",
    }[policy.deadlineAction];
    const deadlineText = policy.deadlineMode === "duration"
      ? `${policy.deadlineDurationValue} ${policy.deadlineDurationUnit} after booking or quotation acceptance`
      : `${policy.deadlineMode === "same_day" ? "the same day" : "the next day"} at ${policy.deadlineTime} (${hotel.timezone} time)`;
    const disabledCategories = Array.isArray(policy.disabledCategories) ? policy.disabledCategories : [];
    const livePolicy = [
      "LIVE BOOKING PAYMENT POLICY (authoritative; overrides any conflicting advance/deadline percentages or rules elsewhere in this prompt):",
      "Apply this policy to new bookings only. For an existing booking, use its saved advanceAmount, advancePercent, and paymentDeadlineAt from customer CRM context.",
      `For menu categories whose policy checkbox is enabled, required advance is ${policy.advancePercent}%.`,
      policy.advancePercent === 0
        ? "For enabled menu categories, no payment proof or advance is required. Do not request payment. The booking still stays pending until staff confirms it."
        : "For enabled menu categories, tell customers the configured advance percentage and amount from the CRM; do not assume a different percentage.",
      disabledCategories.length
        ? `Policy checkbox is OFF for these categories: ${disabledCategories.join(", ")}. Use the existing legacy 20% advance for them and do not apply the configurable deadline/action.`
        : "Policy checkbox is ON for all current menu categories. New menu categories are enabled by default unless their category is explicitly listed as disabled.",
      `Payment deadline: ${deadlineText}.`,
      `The configured deadline/action applies only to categories with the policy checkbox enabled. ${actionText}`,
      "Wedding and Corporate bookings also retain their existing agreement and staff-confirmation requirements.",
    ].join("\n");
    res.set("Cache-Control", "no-store");
    // A failed block must not stop the bot from answering, so the prompt is served without it and the failure is logged.
    const safely = async (what, work) => {
      try { return await work(); } catch (error) { logger.warn(`${what} unavailable for the prompt:`, error.message); return null; }
    };
    const [brief, offers, draft, welcome] = await Promise.all([
      req.query.phone ? safely("Customer brief", () => buildBrief(restaurantId, req.query.phone)) : null,
      safely("Offers", () => offersBlock(restaurantId)),
      req.query.phone ? safely("Booking draft", () => draftBlock(restaurantId, req.query.phone)) : null,
      req.query.phone ? safely("Welcome", () => welcomeBlock(restaurantId, req.query.phone, { agentName: values.AGENT_NAME, hotelName: values.HOTEL_NAME })) : null,
    ]);
    const blocks = [offers, draft, welcome].filter(Boolean);
    res.json({
      success: true,
      data: {
        prompt: buildLiveAgentPrompt({
          brief,
          blocks,
          content: setting.agentPrompt.content,
          delayMinutes,
          livePolicy,
          agents: setting.aiAgents,
          values,
        }),
        revision: setting.agentPrompt.revision,
        bookingPaymentPolicy: policy,
      },
    });
  } catch (error) {
    logger.error("getPublicAgentPrompt error:", error);
    sendCaughtError(req, res, error);
  }
};

// GET /api/settings/agent-prompt/preview?phone=  - the prompt exactly as the bot will receive it (step P4.13).
// The menu, availability and closures are added by the workflow, so the preview says so instead of guessing them.
exports.previewAgentPrompt = async (req, res) => {
  req.restaurantId = req.admin.restaurantId;
  const query = { ...req.query };
  req.query = query;
  const sent = { payload: null };
  const capture = {
    set: () => capture,
    json: (payload) => { sent.payload = payload; return capture; },
    status: () => capture,
  };
  await exports.getPublicAgentPrompt(req, capture);
  if (!sent.payload || !sent.payload.success) return res.status(500).json({ success: false, message: "The preview could not be built." });
  res.json({
    success: true,
    data: {
      prompt: sent.payload.data.prompt,
      revision: sent.payload.data.revision,
      phone: query.phone ? String(query.phone) : "",
      note: "The workflow adds the live menu, availability, closures, learned answers and the booking history on top of this text.",
    },
  });
};

exports.promptWithFollowUpTiming = promptWithFollowUpTiming;
exports.buildCustomerAgentIdentityInstruction = buildCustomerAgentIdentityInstruction;
exports.buildLiveAgentPrompt = buildLiveAgentPrompt;
