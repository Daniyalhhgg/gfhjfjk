const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const safetyCode = workflow.nodes.find((node) => node.name === "Check AI reply (safety)").parameters.jsCode;
const { withCommonNodes } = require("./helpers/workflowFixtures");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const runSafety = new AsyncFunction("$input", "$", safetyCode);
const policyMenu = {
  category: "Hi-Tea Buffet",
  title: "Hi-Tea Buffet",
  price: 2285,
  priceNote: "+ Tax",
  childPolicy: { enabled: true, ageLimit: 5, maxFreeChildren: null, requiresGuardian: false },
};

async function checkReply({ output, userMessage, recentChat = [], bookings = [], menu = policyMenu, language }) {
  const nodes = {
    "Load customer bookings and payments": { data: { bookings, recentChat } },
    "Build menu knowledge for AI": { menuContext: JSON.stringify([menu]) },
    "Final customer message": { userMessage },
    ...(language ? { "Resolve customer language": { data: { language } } } : {}),
  };
  const getNode = (name) => ({ first: () => ({ json: withCommonNodes(nodes)[name] || {} }) });
  const result = await runSafety({ first: () => ({ json: { output } }) }, getNode);
  return result[0].json;
}

test("enabled child policy replaces a price quote with the missing child-count question", async () => {
  const result = await checkReply({
    output: "Hi-Tea Buffet, 14 persons. Total Rs 33,586. Confirm karun?",
    userMessage: "Tomorrow mid slot 14 person my name Daniyal",
    recentChat: [{ customerMessage: "Meny booking karwnai ha hi tes ki", botReply: "Zaroor, kis date par?" }],
    language: "roman",
  });

  assert.equal(result.childPolicyGuarded, true);
  assert.match(result.output, /Aapke 14 guests mein se kitne bachay 5 saal se chhotay hain/);
});

test("the workflow injects a child count answered in the previous chat turn", async () => {
  const action = JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 14 } });
  const result = await checkReply({
    output: action,
    userMessage: "Yes",
    recentChat: [
      { customerMessage: "3", botReply: "The updated total is Rs 30,000. Confirm?" },
      { customerMessage: "Tomorrow, 14 persons", botReply: "Aapke 14 guests mein se kitne bachay 5 saal se chhotay hain?" },
    ],
  });

  assert.deepEqual(JSON.parse(result.output).order.childrenUnderAge, 3);
});

test("the workflow keeps a Roman Urdu child count through the final booking confirmation", async () => {
  const action = JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 6 } });
  const result = await checkReply({
    output: action,
    userMessage: "Thik ha",
    recentChat: [
      { customerMessage: "Thik ha", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" },
      { customerMessage: "Han 2 bachy hai 4 Saal k", botReply: "Total Rs 9,596 banta hai. Confirm karun?" },
      { customerMessage: "6", botReply: "In 6 logon mein se koi bachay bhi hain jo 5 saal se kam umar ke hon?" },
    ],
  });

  assert.deepEqual(JSON.parse(result.output).order.childrenUnderAge, 2);
});

test("zero-child answers are not treated as declining the booking", async () => {
  const recentChat = [
    { customerMessage: "6", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" },
    { customerMessage: "Hi tea ki booking kal 7 se 9, 6 persons", botReply: "Kal, 28 November (Saturday), 7:00 PM to 9:00 PM ke slots available hain." },
  ];
  for (const userMessage of [
    "No",
    "No one",
    "1 bhi nahi",
    "5 saal sy bary hai sary",
    "Koi bhi nahi ha bacha",
    "Koi bacha nahi hai",
    "Sab 5 year sy bary hau",
  ]) {
    const result = await checkReply({
      output: "Theek hai, 5 saal se chhotay koi bachay nahi hain. Kya main Hi-Tea Buffet ki booking aage barhaun?",
      userMessage,
      recentChat,
      language: "roman",
    });

    assert.equal(result.childPolicyQuoteGenerated, true, userMessage);
    assert.match(result.output, /Hi-Tea Buffet.*28 November.*7:00 PM to 9:00 PM.*6 guests/s);
    assert.match(result.output, /Rs 13,710.*advance Rs 2,742/s);
    assert.doesNotMatch(result.output, /booking aage barhaun/);
    assert.doesNotMatch(result.output, /future|booking nahi karwana/i);
  }
});

test("affirmatives after an unpriced continue question produce one priced quote instead of repeating it", async () => {
  const unpricedPrompt = "Theek hai, 5 saal se chhotay koi bachay nahi hain. Kya main Hi-Tea Buffet ki booking aage barhaun?";
  const recentChat = [
    { customerMessage: "Nahi", botReply: unpricedPrompt },
    { customerMessage: "12", botReply: "Aapke 12 guests mein se kitne bachay 5 saal se chhotay hain?" },
    { customerMessage: "Kal wali last slots kar do", botReply: "Kal, 28 November (Saturday), 7:00 PM to 9:00 PM ka slot available hai." },
  ];

  for (const userMessage of ["Gg han", "Yes barhao", "Yes proceed please"]) {
    const result = await checkReply({
      output: unpricedPrompt,
      userMessage,
      recentChat,
    });

    assert.equal(result.childPolicyQuoteGenerated, true, userMessage);
    assert.match(result.output, /28 November.*7:00 PM to 9:00 PM.*12 guests/s, userMessage);
    assert.match(result.output, /Rs 27,420.*advance Rs 5,484/s, userMessage);
    assert.doesNotMatch(result.output, /Kya main .*booking aage barhaun|Would you like me to continue/i, userMessage);
  }
});

test("zero-child Roman Urdu variants are injected as zero on booking actions", async () => {
  const action = JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 6 } });
  const answers = [
    "No",
    "No one",
    "1 bhi nahi",
    "ek bhi nahi",
    "Nahi mera Matlab tha 5 saal sy koi bhi chota nahi",
    "5 saal sy bary hai sary",
  ];

  for (const userMessage of answers) {
    const result = await checkReply({
      output: action,
      userMessage,
      recentChat: [{ customerMessage: "6", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" }],
    });

    assert.equal(JSON.parse(result.output).order.childrenUnderAge, 0, userMessage);
  }
});

test("the safety guard accepts the AI's context-based count when phrasing is outside the parser", async () => {
  const action = JSON.stringify({
    action: "create_booking",
    order: { category: "Hi-Tea Buffet", persons: 6, childrenUnderAge: 0 },
  });
  const result = await checkReply({
    output: action,
    userMessage: "The youngest is already five",
    recentChat: [{ customerMessage: "6 guests", botReply: "How many are younger than 5?" }],
  });

  assert.equal(JSON.parse(result.output).order.childrenUnderAge, 0);
});

test("an affirmative after the child-adjusted quote does not ask the child count again", async () => {
  const quote = "Theek hai Daniyal! Hi-Tea Buffet, 6 guests. Total Rs 13,710. Confirm karun?";
  const result = await checkReply({
    output: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?",
    userMessage: "G thik ha",
    recentChat: [
      { customerMessage: "5 saal sy bary hai sary", botReply: quote },
      { customerMessage: "1 bhi nahi", botReply: "Theek hai, samajh gaya." },
      { customerMessage: "6", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" },
    ],
  });

  assert.equal(result.childPolicyContextRestored, true);
  assert.equal(result.output, quote);
});

test("a success claim is rejected unless a matching child-policy booking exists", async () => {
  const quote = "Saturday, 28 November, 7:00 PM to 9:00 PM, Hi-Tea Buffet for 6 adults. Total Rs 13,710. Confirm karun?";
  const recentChat = [
    { customerMessage: "5 saal sy bary hai sary", botReply: quote },
    { customerMessage: "1 bhi nahi", botReply: "Theek hai, samajh gaya." },
    { customerMessage: "6", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" },
  ];
  const successClaim = "Aapki booking Saturday ke liye successfully process ho chuki hai.";

  const noBooking = await checkReply({
    output: successClaim,
    userMessage: "5 saal sy bary hai sary",
    recentChat,
  });
  assert.equal(noBooking.guarded, true);
  assert.match(noBooking.output, /booking CRM mein save nahi hui|could not save that booking/i);

  const unrelatedBooking = await checkReply({
    output: successClaim,
    userMessage: "5 saal sy bary hai sary",
    recentChat,
    bookings: [{
      status: "pending",
      category: "Dinner Buffet",
      date: "2026-11-28",
      time: "19:00",
      guests: 2,
    }],
  });
  assert.equal(unrelatedBooking.guarded, true);
  assert.match(unrelatedBooking.output, /booking CRM mein save nahi hui|could not save that booking/i);

  const matchingBooking = await checkReply({
    output: successClaim,
    userMessage: "5 saal sy bary hai sary",
    recentChat,
    bookings: [{
      status: "pending",
      category: "Hi-Tea Buffet",
      date: "2026-11-28",
      time: "19:00",
      guests: 6,
    }],
  });
  assert.equal(matchingBooking.guarded, false);
  assert.equal(matchingBooking.output, successClaim);
});

test("the safety guard does not claim payment details were sent when none appear in chat", async () => {
  const quote = "Saturday, 28 November, 7:00 PM to 9:00 PM, Hi-Tea Buffet for 6 adults. Total Rs 13,710. Confirm karun?";
  const result = await checkReply({
    output: "Aapki booking save ho gayi hai. System ki taraf se advance payment ki details mil gayi hongi. Please 10% advance pay karke screenshot bhej dein.",
    userMessage: "Next",
    recentChat: [{ customerMessage: "G thik ha", botReply: quote }],
    bookings: [{
      status: "pending",
      category: "Hi-Tea Buffet",
      date: "2026-11-28",
      time: "19:00",
      guests: 6,
    }],
  });

  assert.equal(result.guarded, true);
  assert.match(result.output, /payment details have not been shared/i);
  assert.doesNotMatch(result.output, /mil gayi hongi|10% advance pay karke screenshot/i);
});

test("the workflow does not request payment proof before the child-policy booking is saved", async () => {
  const quote = "Hi-Tea Buffet for 6 guests, including 2 under-five children. Total Rs 9,596. Confirm karun?";
  const recentChat = [
    { customerMessage: "Han bus booking hi karwani", botReply: "Zaroor! Aap kis service ya restaurant ke liye booking karwana chahte hain?" },
    { customerMessage: "2", botReply: "Theek hai! Aur koi sawal ya madad chahiye?" },
    { customerMessage: "Thik ha", botReply: "Aapke 6 guests mein se kitne bachay 5 saal se chhotay hain?" },
    { customerMessage: "Han 2 bachy hai 4 Saal k", botReply: quote },
  ];
  const proofRequest = await checkReply({
    output: "I cannot see a payment screenshot linked to your booking yet. Please resend it here.",
    userMessage: "Ye meri confirm kar do",
    recentChat,
  });

  assert.equal(proofRequest.childPolicyContextRestored, true);
  assert.doesNotMatch(proofRequest.output, /screenshot|payment proof/i);
  assert.match(proofRequest.output, /Hi-Tea Buffet for 6 guests/);

  const serviceRestart = await checkReply({
    output: "Zaroor! Aap kis service ya restaurant ke liye booking karwana chahte hain?",
    userMessage: "Han bus booking hi karwani",
    recentChat,
  });
  assert.equal(serviceRestart.childPolicyContextRestored, true);
  assert.doesNotMatch(serviceRestart.output, /kis service|which service/i);
});

test("guardian-required policies ask a follow-up and preserve a later yes/no answer", async () => {
  const guardianMenu = {
    ...policyMenu,
    childPolicy: { ...policyMenu.childPolicy, requiresGuardian: true },
  };
  const action = JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 14 } });
  const followup = await checkReply({
    output: action,
    userMessage: "3",
    recentChat: [{ customerMessage: "Tomorrow, 14 persons", botReply: "How many children are under 5?" }],
    menu: guardianMenu,
  });
  assert.equal(followup.childPolicyGuarded, true);
  assert.match(followup.output, /parent or guardian/);

  const saved = await checkReply({
    output: action,
    userMessage: "Yes",
    recentChat: [
      { customerMessage: "Yes", botReply: "The total is Rs 30,000. Confirm?" },
      { customerMessage: "3", botReply: "Will these children be accompanied by a parent or guardian?" },
      { customerMessage: "Tomorrow, 14 persons", botReply: "How many children are under 5?" },
    ],
    menu: guardianMenu,
  });
  const savedOrder = JSON.parse(saved.output).order;
  assert.equal(savedOrder.childrenUnderAge, 3);
  assert.equal(savedOrder.guardianAccompanied, true);
});

test("disabled policies preserve booking actions and over-total child counts are clarified", async () => {
  const action = JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 2 } });
  const disabled = await checkReply({
    output: action,
    userMessage: "Book it",
    menu: { ...policyMenu, childPolicy: { ...policyMenu.childPolicy, enabled: false } },
  });
  assert.equal(disabled.output, action);
  assert.equal(disabled.childPolicyGuarded, undefined);

  const excessive = await checkReply({
    output: JSON.stringify({ action: "create_booking", order: { category: "Hi-Tea Buffet", persons: 2 } }),
    userMessage: "3 children under 5",
  });
  assert.equal(excessive.childPolicyGuarded, true);
  assert.match(excessive.output, /cannot exceed the total guests/);
});

test("the safety node never exposes internal media-handling text to customers", async () => {
  const nodes = {
    "Load customer bookings and payments": {
      data: {
        bookings: [{ status: "pending", paymentProofOnFile: true }],
        recentChat: [],
      },
    },
    "Build menu knowledge for AI": { menuContext: JSON.stringify([policyMenu]) },
    "Final customer message": { userMessage: "Ye lo screen shot" },
    "Resolve customer language": { data: { language: "roman" } },
  };
  const getNode = (name) => ({ first: () => ({ json: withCommonNodes(nodes)[name] || {} }) });
  const result = await runSafety({
    first: () => ({ json: { output: "(The system handles media uploads automatically. I should not respond to this message.)" } }),
  }, getNode);

  assert.doesNotMatch(result[0].json.output, /system handles media uploads automatically|should not respond/i);
  assert.match(result[0].json.output, /screenshot mil gaya hai/i);
});

test("the workflow leaves child questions and prices to the CRM booking_price tool", () => {
  const prompt = workflow.nodes.find((node) => node.name === "AI Agent (the brain)").parameters.options.systemMessage;
  const defaultPrompt = JSON.parse(fs.readFileSync(path.join(__dirname, "../config/defaultAgentPrompt.json"), "utf8")).prompt;

  assert.match(prompt, /use the booking_price tool/i);
  assert.match(prompt, /never count children or work out those totals yourself/i);
  assert.match(prompt, /A direct no to a question about children means zero children/i);
  assert.match(defaultPrompt, /never ask an unpriced generic.*continue/i);
});
