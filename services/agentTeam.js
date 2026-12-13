const AppError = require('../errors/AppError');
const { DUTIES, DUTY_COVERS, DEFAULT_HANDOVER_STYLE } = require('../config/agentDuties');

// Who says what (step P4.10). Each duty belongs to exactly one active agent, and that agent's name signs the messages of the duty.
// A team saved before duties existed has no duties at all; its conversation agent is then the one assigned to the
// Customer Inquiries page, as before, and the other duties have no owner until staff assign them.
const LEGACY_CONVERSATION_ROLE = 'query handling';

const activeAgents = (agents) => (Array.isArray(agents) ? agents : []).filter((agent) => agent && agent.active !== false);
const usesDuties = (agents) => activeAgents(agents).some((agent) => Array.isArray(agent.duties) && agent.duties.length);

const legacyConversationOwner = (agents) => {
  const onInquiries = activeAgents(agents).filter((agent) => Array.isArray(agent.pages) && agent.pages.includes('inquiries'));
  return onInquiries.find((agent) => String(agent.role || '').trim().toLocaleLowerCase() === LEGACY_CONVERSATION_ROLE) || onInquiries[0] || null;
};

// The agent who owns a duty, or null when nobody does.
const ownerOf = (agents, duty) => {
  if (usesDuties(agents)) return activeAgents(agents).find((agent) => (agent.duties || []).includes(duty)) || null;
  return duty === 'conversation' ? legacyConversationOwner(agents) : null;
};

// Throws when a team that uses duties leaves a duty without an owner or gives it to two agents.
const validateDuties = (agents) => {
  if (!usesDuties(agents)) return;
  for (const duty of DUTIES) {
    const owners = activeAgents(agents).filter((agent) => (agent.duties || []).includes(duty));
    if (owners.length === 0) throw new AppError('AGENT_DUTY_UNASSIGNED', { details: { duty }, message: `The duty "${duty}" has no agent. Assign it before saving.` });
    if (owners.length > 1) throw new AppError('AGENT_DUTY_CONFLICT', { details: { duty, agents: owners.map((agent) => agent.name) }, message: `The duty "${duty}" belongs to ${owners.map((agent) => agent.name).join(' and ')}. Keep it with one agent.` });
  }
};

// Values for {{AGENT_NAME}} and {{AGENT_ROLE}} in a message of this duty. Empty when the duty has no owner.
const agentVars = (agents, duty) => {
  const owner = ownerOf(agents, duty) || ownerOf(agents, 'conversation');
  return { AGENT_NAME: owner ? owner.name : '', AGENT_ROLE: owner ? owner.role : '' };
};

// Every active agent and what they handle, so the bot can answer "who handles my booking?".
const teamSummary = (agents) => activeAgents(agents).map((agent) => {
  const duties = usesDuties(agents) ? (agent.duties || []) : (legacyConversationOwner(agents) === agent ? ['conversation'] : []);
  return `${agent.name} (${agent.role})${duties.length ? `: ${duties.map((duty) => `${duty} — ${DUTY_COVERS[duty]}`).join('; ')}` : ''}`;
}).join('\n');

const introFor = (agent, language) => {
  if (!agent || !agent.introLine) return '';
  return String(agent.introLine[language] || agent.introLine.en || '').trim();
};

// When the duty changes hands in team_voice, the new agent introduces itself once. single_voice never adds a line.
const handOverLine = ({ agents, fromDuty, toDuty, language, style = DEFAULT_HANDOVER_STYLE }) => {
  if (style !== 'team_voice' || !fromDuty || fromDuty === toDuty) return '';
  const from = ownerOf(agents, fromDuty);
  const to = ownerOf(agents, toDuty);
  if (!to || (from && from.id === to.id)) return '';
  return introFor(to, language);
};

// Which agent answers for what, used by the page preview ("Customer asks your name -> Daniyal").
const previewRows = (agents) => [
  { situation: 'Customer asks your name', duty: 'conversation' },
  { situation: 'Booking confirmed', duty: 'booking' },
  { situation: 'Payment proof received', duty: 'payment' },
  { situation: 'Follow-up reminder', duty: 'follow_up' },
  { situation: 'Wedding or corporate quote', duty: 'events' },
  { situation: 'Campaign message', duty: 'broadcast' },
  { situation: 'Connecting to a person', duty: 'handoff' },
].map((row) => ({ ...row, agent: (ownerOf(agents, row.duty) || {}).name || null }));

// A team saved before duties existed: work the duties out from the pages each agent already has, so the hotel does not
// have to set them up by hand. The agent who answered customers keeps the customer duties; the others keep their own area.
const PAGE_FOR_DUTY = Object.freeze({ follow_up: 'Reminderspage', broadcast: 'broadcast', reporting: 'dashboard' });
const deriveDuties = (agents) => {
  const active = activeAgents(agents);
  if (!active.length || usesDuties(agents)) return agents;
  const main = legacyConversationOwner(agents) || active[0];
  const onPage = (page) => active.find((agent) => Array.isArray(agent.pages) && agent.pages.includes(page) && agent !== main) || main;
  const owners = new Map(DUTIES.map((duty) => [duty, PAGE_FOR_DUTY[duty] ? onPage(PAGE_FOR_DUTY[duty]) : main]));
  return (Array.isArray(agents) ? agents : []).map((agent) => ({
    ...(agent.toObject ? agent.toObject() : agent),
    duties: DUTIES.filter((duty) => owners.get(duty) === agent),
  }));
};

module.exports = { deriveDuties, usesDuties, ownerOf, validateDuties, agentVars, teamSummary, introFor, handOverLine, previewRows, activeAgents, legacyConversationOwner };
