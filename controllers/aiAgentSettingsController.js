const Setting = require("../models/Setting");
const logger = require("../utils/logger");
const agentTeam = require("../services/agentTeam");
const { DUTIES, DUTY_COVERS, HANDOVER_STYLES, DEFAULT_HANDOVER_STYLE } = require("../config/agentDuties");

const DEFAULT_AI_AGENTS = [
  { id: "ava", name: "Ava", role: "Query Handling", duties: ["conversation", "booking", "payment", "events", "handoff"], pages: ["inquiries", "chat", "bookings", "agentrequests", "wedding-bookings", "corporate-bookings"] },
  { id: "remy", name: "Remy", role: "Follow-up", duties: ["follow_up", "broadcast"], pages: ["Reminderspage", "broadcast"] },
  { id: "nova", name: "Nova", role: "Data Managing", duties: ["reporting"], pages: ["dashboard", "customers", "customer-details", "chat"] },
];

const ALLOWED_AGENT_IDS = new Set(DEFAULT_AI_AGENTS.map((agent) => agent.id));
const MAX_AI_AGENTS = 12;
const DEFAULT_AI_TEAM_LABELS = { title: "AI team", subtitle: "Assigned to this page" };
const ALLOWED_PAGES = new Set([
  "dashboard",
  "agentrequests",
  "inquiries",
  "Reminderspage",
  "customers",
  "broadcast",
  "chat",
  "customer-details",
  "bookings",
  "wedding-bookings",
  "corporate-bookings",
]);

// What the agents page needs besides the agents: the duty list, the hand-over style and who answers for what.
const teamExtras = (setting) => ({
  duties: DUTIES.map((duty) => ({ duty, covers: DUTY_COVERS[duty] })),
  handoverStyle: setting.agentHandoverStyle || DEFAULT_HANDOVER_STYLE,
  preview: agentTeam.previewRows(setting.aiAgents),
});

exports.getAiAgentSettings = async (req, res) => {
  try {
    const setting = await Setting.findOneAndUpdate(
      { restaurantId: req.admin.restaurantId },
      { $setOnInsert: { restaurantId: req.admin.restaurantId, aiAgents: DEFAULT_AI_AGENTS } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );

    if (!setting.aiAgents?.length) {
      setting.aiAgents = DEFAULT_AI_AGENTS;
      await setting.save();
    } else if (!agentTeam.usesDuties(setting.aiAgents)) {
      // This hotel was set up before duties existed: fill them in once from the pages the agents already have.
      setting.aiAgents = agentTeam.deriveDuties(setting.aiAgents);
      await setting.save();
      logger.debug(`AI agent duties filled in for ${req.admin.restaurantId} from the existing page assignment.`);
    }

    res.json({
      success: true,
      data: {
        agents: setting.aiAgents,
        teamLabels: setting.aiTeamLabels || DEFAULT_AI_TEAM_LABELS,
        ...teamExtras(setting),
      },
    });
  } catch (error) {
    logger.error("getAiAgentSettings error:", error);
    res.status(500).json({ success: false, message: "Could not load AI agent settings." });
  }
};

exports.updateAiAgentSettings = async (req, res) => {
  try {
    const submitted = req.body?.agents;
    const submittedLabels = req.body?.teamLabels;
    // A team that assigns duties may rename or remove any agent, as long as every duty keeps one owner.
    const assignsDuties = Array.isArray(submitted) && submitted.some((agent) => Array.isArray(agent?.duties) && agent.duties.length);
    if (!Array.isArray(submitted) || submitted.length < (assignsDuties ? 1 : DEFAULT_AI_AGENTS.length) || submitted.length > MAX_AI_AGENTS) {
      return res.status(400).json({ success: false, message: assignsDuties ? `Include at least one agent and no more than ${MAX_AI_AGENTS} agents.` : `Include all three built-in agents and no more than ${MAX_AI_AGENTS} agents total.` });
    }
    const handoverStyle = req.body?.handoverStyle === undefined ? undefined : req.body.handoverStyle;
    if (handoverStyle !== undefined && !HANDOVER_STYLES.includes(handoverStyle)) {
      return res.status(400).json({ success: false, message: "The hand-over style is not valid." });
    }
    if (!submittedLabels || typeof submittedLabels !== "object" || Array.isArray(submittedLabels)) {
      return res.status(400).json({ success: false, message: "AI team title and subtitle are required." });
    }
    const teamLabels = {
      title: typeof submittedLabels.title === "string" ? submittedLabels.title.trim() : "",
      subtitle: typeof submittedLabels.subtitle === "string" ? submittedLabels.subtitle.trim() : "",
    };
    if (!teamLabels.title || teamLabels.title.length > 40 || !teamLabels.subtitle || teamLabels.subtitle.length > 80) {
      return res.status(400).json({ success: false, message: "AI team title (1–40 characters) and subtitle (1–80 characters) are required." });
    }

    const seenIds = new Set();
    const seenNames = new Set();
    const agents = [];
    for (const agent of submitted) {
      const validId = typeof agent?.id === "string" &&
        (ALLOWED_AGENT_IDS.has(agent.id) || /^custom-[a-z0-9-]{8,80}$/.test(agent.id) || (assignsDuties && /^[a-z0-9][a-z0-9-]{1,79}$/.test(agent.id)));
      if (!agent || typeof agent !== "object" || !validId || seenIds.has(agent.id)) {
        return res.status(400).json({ success: false, message: "The AI agent list contains an invalid or repeated profile." });
      }

      const name = typeof agent.name === "string" ? agent.name.trim() : "";
      const role = typeof agent.role === "string" ? agent.role.trim() : "";
      if (!name || name.length > 40 || !role || role.length > 60) {
        return res.status(400).json({ success: false, message: "Agent names (1–40 characters) and roles (1–60 characters) are required." });
      }
      const normalizedName = name.toLocaleLowerCase();
      if (seenNames.has(normalizedName)) {
        return res.status(400).json({ success: false, message: "Each AI agent must have a different name." });
      }
      if (!Array.isArray(agent.pages) || agent.pages.some((page) => !ALLOWED_PAGES.has(page)) || new Set(agent.pages).size !== agent.pages.length) {
        return res.status(400).json({ success: false, message: "One or more assigned pages are invalid or repeated." });
      }

      const duties = Array.isArray(agent.duties) ? agent.duties : [];
      if (duties.some((duty) => !DUTIES.includes(duty)) || new Set(duties).size !== duties.length) {
        return res.status(400).json({ success: false, message: "One or more duties are invalid or repeated." });
      }
      const intro = agent.introLine && typeof agent.introLine === "object" ? agent.introLine : {};
      const clean = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

      seenIds.add(agent.id);
      seenNames.add(normalizedName);
      agents.push({
        id: agent.id, name, role, pages: agent.pages, duties,
        active: agent.active !== false,
        avatar: clean(agent.avatar, 500),
        tone: clean(agent.tone, 120),
        introLine: { en: clean(intro.en, 200), roman: clean(intro.roman, 200), ur: clean(intro.ur, 200) },
      });
    }

    try { agentTeam.validateDuties(agents); } catch (dutyError) {
      return res.status(dutyError.httpStatus || 400).json({ success: false, code: dutyError.code, message: dutyError.message, details: dutyError.details });
    }
    if (!assignsDuties && [...ALLOWED_AGENT_IDS].some((id) => !seenIds.has(id))) {
      return res.status(400).json({ success: false, message: "The three built-in agent profiles must remain in the configuration." });
    }

    const setting = await Setting.findOneAndUpdate(
      { restaurantId: req.admin.restaurantId },
      {
        $set: { aiAgents: agents, aiTeamLabels: teamLabels, ...(handoverStyle ? { agentHandoverStyle: handoverStyle } : {}) },
        $setOnInsert: { restaurantId: req.admin.restaurantId },
      },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
    );

    const io = req.app.get("io");
    if (io) io.to("chat-admins").emit("ai_agent_settings_updated");

    res.json({
      success: true,
      data: {
        agents: setting.aiAgents,
        teamLabels: setting.aiTeamLabels,
        ...teamExtras(setting),
      },
    });
  } catch (error) {
    logger.error("updateAiAgentSettings error:", error);
    res.status(500).json({ success: false, message: "Could not save AI agent settings." });
  }
};
