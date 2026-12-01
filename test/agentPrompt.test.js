const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildCustomerAgentIdentityInstruction,
  buildLiveAgentPrompt,
  promptWithFollowUpTiming,
} = require("../controllers/agentPromptController");

test("keeps custom rules added after the automatic reminder section", () => {
  const customRule = "- New hotel-specific support rule added by the admin.";
  const prompt = `AUTOMATIC FOLLOW-UP REMINDERS\nFollow up exactly 24 hours after the timestamp.\n${customRule}`;

  const result = promptWithFollowUpTiming(prompt, 1440);

  assert.ok(result.includes(customRule));
  assert.ok(result.includes("after the live CRM-configured delay (1 day)"));
});

test("replaces only default follow-up timing wording and preserves other prompt text", () => {
  const customRule = "- Preserve this custom instruction.";
  const prompt = `Before reminders.\nThe schedule is fixed at 24 elapsed hours; ${customRule}\nUse the configured schedule, saying we will follow up in 24 hours.`;

  const result = promptWithFollowUpTiming(prompt, 120);

  assert.ok(result.startsWith("Before reminders."));
  assert.ok(result.includes(customRule));
  assert.ok(result.includes("live CRM Follow-up Reminders setting controls the delay (2 hours)"));
  assert.ok(result.includes("stating that we will follow up in 2 hours"));
});

test("uses the assigned Customer Inquiries agent name for customer-facing identity", () => {
  const instruction = buildCustomerAgentIdentityInstruction([
    { name: "Sana", role: "Query Handling", pages: ["inquiries", "chat"] },
    { name: "Remy", role: "Follow-up", pages: ["Reminderspage"] },
    { name: "Nova", role: "Data Managing", pages: ["customers"] },
  ]);

  assert.ok(instruction.includes('assigned to the Customer Inquiries page is "Sana"'));
  assert.ok(instruction.includes('identify yourself as "Sana"'));
});

test("uses the fallback name when no agent is assigned to Customer Inquiries", () => {
  const instruction = buildCustomerAgentIdentityInstruction([
    { name: "Remy", role: "Follow-up", pages: ["Reminderspage"] },
    { name: "Nova", role: "Data Managing", pages: ["customers"] },
  ]);

  assert.ok(instruction.includes('use the fallback name "Ava"'));
  assert.ok(instruction.includes('identify yourself as "Ava"'));
});

test("prefers the Query Handling agent among multiple Customer Inquiries assignments", () => {
  const instruction = buildCustomerAgentIdentityInstruction([
    { name: "Nova", role: "Data Managing", pages: ["inquiries"] },
    { name: "Sana", role: "Query Handling", pages: ["inquiries"] },
  ]);

  assert.ok(instruction.includes('identify yourself as "Sana"'));
  assert.ok(!instruction.includes('identify yourself as "Nova"'));
});

test("keeps requested offers tied to the matching service category", () => {
  const prompt = buildLiveAgentPrompt({
    content: "Admin prompt",
    delayMinutes: 1440,
    livePolicy: "Live booking policy",
    agents: [{ name: "Sana", role: "Query Handling", pages: ["inquiries"] }],
  });

  assert.match(prompt, /identify the requested service from the latest message/i);
  assert.match(prompt, /only offer and promotion details listed under that same service category/i);
  assert.match(prompt, /Never borrow or combine an offer from another service category/i);
  assert.match(prompt, /matching service has no current offer configured/i);
  assert.match(prompt, /each offer with its own service category clearly labelled/i);
  assert.match(prompt, /use only details from that exact category entry in LIVE MENU FROM CRM/i);
  assert.match(prompt, /never switch to a different category just because it has media/i);
  assert.match(prompt, /If the service is ambiguous .* ask which service they mean/i);
  assert.match(prompt, /only from the exact matching service category's current CRM menu\/media/i);
  assert.match(prompt, /answer only with that service's current offer or say that none is active/i);
  assert.match(prompt, /workflow sends configured media automatically/i);
  assert.match(prompt, /short affirmative reply to your immediately preceding media offer as consent/i);
  assert.match(prompt, /Infer what the customer wants from natural phrasing and relevant recent conversation, not exact keywords/i);
  assert.match(prompt, /Resolve short follow-ups such as 'kya hai\?', 'kya milta hai\?', 'isme kya hai\?'/i);
  assert.match(prompt, /Fulfill the inferred intent directly/i);
  assert.match(prompt, /Ask a clarification only if the service or request is still genuinely ambiguous/i);
  assert.match(prompt, /one photo for each room type with its matching details by default/i);
  assert.match(prompt, /every configured photo only when the customer explicitly asks for all room photos/i);
  assert.match(prompt, /Koi bhi nahi ha bacha/i);
  assert.match(prompt, /calculate and present the configured total and advance/i);
  assert.match(prompt, /describe it as pending while payment or staff verification is still required/i);
  assert.match(prompt, /Never claim the booking is confirmed until the CRM\/workflow reports that status/i);
  assert.match(prompt, /identify yourself as "Sana"/);
});
