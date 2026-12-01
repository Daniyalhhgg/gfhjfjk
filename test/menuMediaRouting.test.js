const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workflow = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "n8n-workflows", "Hotel d'GATES - WhatsApp AI Booking Bot.json"),
  "utf8",
));
const route = workflow.nodes.find((node) => node.name === "Route the AI answer");
const prepNode = workflow.nodes.find((node) => node.name === "Prepare A La Carte menu reply");
const servicePrepNode = workflow.nodes.find((node) => node.name === "Prepare service details with media");
const collectNode = workflow.nodes.find((node) => node.name === "Collect menu pictures");
const saveNode = workflow.nodes.find((node) => node.name === "Save menu chat in history");
const safetyNode = workflow.nodes.find((node) => node.name === "Check AI reply (safety)");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const runSafety = new AsyncFunction("$input", "$", safetyNode.parameters.jsCode);

const nodeLookup = (values) => (name) => ({ first: () => ({ json: values[name] || {} }) });
const getMenuPictureReply = async ({ userMessage, output, menus, roomTypes = [] }) => {
  const values = {
    "Final customer message": { userMessage },
    "Load customer bookings and payments": { data: { bookings: [], eventBookings: [], recentChat: [] } },
    "Load menus and prices": { data: menus },
    "Load room types": { data: roomTypes },
    "Build menu knowledge for AI": { menuContext: JSON.stringify(menus) },
  };
  const result = await runSafety({ first: () => ({ json: { output } }) }, nodeLookup(values));
  return result[0].json;
};
const prepareServiceMedia = async ({ userMessage, output, menus = [], roomTypes = [], recentChat = [] }) => {
  const values = {
    "Final customer message": { userMessage, fromNumber: "923001234567" },
    "Load customer bookings and payments": { data: { recentChat } },
    "Load menus and prices": { data: menus },
    "Load room types": { data: roomTypes },
  };
  const result = await new AsyncFunction("$input", "$", servicePrepNode.parameters.jsCode)(
    { first: () => ({ json: { output } }) },
    nodeLookup(values),
  );
  return { prepared: result[0].json, getNode: nodeLookup(values) };
};
const getSwitchResult = (ruleIndex, output, userMessage, recentChat = []) => {
  const expression = route.parameters.rules.values[ruleIndex].conditions.conditions[0].leftValue
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const evaluate = new Function("$json", "$", `return (${expression});`);
  return evaluate({ output }, nodeLookup({
    "Final customer message": { userMessage },
    "Load customer bookings and payments": { data: { recentChat } },
  }));
};

test("service media routing follows the requested category before AI markers", () => {
  const oldMarker = "Text reply. ***SEND_DINNER_IMAGES***";
  const hiTeaMarker = "Text reply. ***SEND_HITEA_IMAGES***";
  const newMarker = "Text reply. ***SEND_ALACARTE_IMAGES***";

  assert.equal(getSwitchResult(2, hiTeaMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(3, hiTeaMarker, "Send your Ala carte menu"), false);
  assert.equal(getSwitchResult(4, oldMarker, "Send your Ala carte menu"), false);
  assert.equal(getSwitchResult(8, oldMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(8, hiTeaMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(8, newMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(8, "Here is the menu.", "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(2, oldMarker, "Send your dinner buffet menu"), true);
  assert.equal(getSwitchResult(4, oldMarker, "Send your dinner buffet menu"), true);
  assert.equal(getSwitchResult(2, oldMarker, "Hi-Tea Buffet"), true);
  assert.equal(getSwitchResult(2, oldMarker, "Menu picture"), true);
});

test("service menu markers take only the exact-category routing branch", () => {
  assert.equal(route.parameters.options.allMatchingOutputs, false);
  assert.equal(getSwitchResult(2, "AI text. ***SEND_DINNER_IMAGES***", "Hi-Tea Buffet details"), true);
  assert.equal(getSwitchResult(4, "AI text. ***SEND_DINNER_IMAGES***", "Hi-Tea Buffet details"), true);
});

test("A La Carte menu media comes from the matching CRM category only", async () => {
  const menus = [
    { category: "Hi-Tea Buffet", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
    { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
    {
      category: "D'Fusion Revolving Restaurant: A La Carte Menu",
      whatsappText: "D'Fusion A La Carte\nRs 2,500 per person",
      media: {
        imageUrls: ["https://cdn.example/ala-carte.png"],
        pdfUrls: ["https://cdn.example/ala-carte.pdf"],
      },
    },
  ];
  const values = {
    "Check AI reply (safety)": { output: "A La Carte menu is on its way. ***SEND_ALACARTE_IMAGES***" },
    "Load menus and prices": { data: menus },
    "Final customer message": { userMessage: "A La Carte menu please", fromNumber: "923001234567" },
  };
  const getNode = nodeLookup(values);
  const prepare = new AsyncFunction("$input", "$", prepNode.parameters.jsCode);
  const prepared = (await prepare({ first: () => ({ json: {} }) }, getNode))[0].json;

  assert.equal(prepared.category, "D'Fusion Revolving Restaurant: A La Carte Menu");
  assert.equal(prepared.output, "D'Fusion A La Carte\nRs 2,500 per person");

  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), [
    "https://cdn.example/ala-carte.png",
    "https://cdn.example/ala-carte.pdf",
  ]);
  assert.deepEqual(assets.map((item) => item.json.type), ["image", "document"]);
});

test("Hi-Tea details and pictures come only from the exact Hi-Tea CRM menu", async () => {
  const hiTeaDetails = "Hi-Tea Buffet\nRs 3,350 per person\nTea, snacks, and desserts";
  const menus = [
    {
      category: "Hi-Tea Buffet",
      whatsappText: hiTeaDetails,
      media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] },
    },
    {
      category: "Dinner Buffet",
      whatsappText: "Dinner Buffet\nRs 4,500 per person\nDinner dishes",
      media: { imageUrls: ["https://cdn.example/dinner.jpg"] },
    },
  ];
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please share Hi-Tea Buffet details and pictures",
    output: "Dinner Buffet has a different menu. ***SEND_DINNER_IMAGES***",
    menus,
  });

  assert.equal(getSwitchResult(2, "Dinner Buffet has a different menu.", "Please share Hi-Tea Buffet details and pictures"), true);
  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.output, hiTeaDetails);

  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), ["https://cdn.example/hi-tea.jpg"]);
});

test("compound service names resolve to their exact CRM categories", async () => {
  const { prepared } = await prepareServiceMedia({
    userMessage: "Please share Auditorium Movie Night with Hi-Tea details",
    output: "Wrong Hi-Tea details",
    menus: [
      { category: "Hi-Tea Buffet", whatsappText: "Wrong category" },
      { category: "Auditorium / Movie Night + Hi-Tea", whatsappText: "Auditorium package details" },
    ],
  });

  assert.equal(prepared.category, "Auditorium / Movie Night + Hi-Tea");
  assert.match(prepared.output, /^Auditorium package details/);

  const corporate = await prepareServiceMedia({
    userMessage: "Please share Corporate meeting room details",
    output: "Wrong Rooms menu",
    menus: [
      { category: "Rooms", whatsappText: "Wrong category" },
      { category: "Corporate", whatsappText: "Corporate package details" },
    ],
  });
  assert.equal(corporate.prepared.category, "Corporate");
  assert.match(corporate.prepared.output, /^Corporate package details/);
});

test("requested service sends only its CRM media and active offer attachments", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please share Hi-Tea Buffet details and offers",
    output: "Dinner Buffet offer. ***SEND_DINNER_IMAGES***",
    menus: [
      {
        category: "Hi-Tea Buffet",
        whatsappText: "Hi-Tea details\nFriday offer: 15% off",
        media: {
          imageUrls: ["https://cdn.example/hi-tea.jpg"],
          pdfUrls: ["https://cdn.example/hi-tea.pdf"],
          videoUrl: "https://cdn.example/hi-tea.mp4",
          voiceNoteUrl: "https://cdn.example/hi-tea.ogg",
        },
        activeOffers: [{
          title: "Hi-Tea Friday offer",
          discountText: "15% off",
          imageUrl: "https://cdn.example/hi-tea-offer.jpg",
          voiceNoteUrl: "https://cdn.example/hi-tea-offer.ogg",
        }],
        offers: [{
          title: "Expired offer",
          isActive: false,
          imageUrl: "https://cdn.example/expired-offer.jpg",
        }],
      },
      {
        category: "Dinner Buffet",
        media: {
          imageUrls: ["https://cdn.example/dinner.jpg"],
          pdfUrls: ["https://cdn.example/dinner.pdf"],
          videoUrl: "https://cdn.example/dinner.mp4",
          voiceNoteUrl: "https://cdn.example/dinner.ogg",
        },
        activeOffers: [{
          title: "Dinner offer",
          imageUrl: "https://cdn.example/dinner-offer.jpg",
          voiceNoteUrl: "https://cdn.example/dinner-offer.ogg",
        }],
      },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.output, "Hi-Tea details\nFriday offer: 15% off");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => [json.type, json.url]), [
    ["image", "https://cdn.example/hi-tea.jpg"],
    ["document", "https://cdn.example/hi-tea.pdf"],
    ["video", "https://cdn.example/hi-tea.mp4"],
    ["audio", "https://cdn.example/hi-tea.ogg"],
    ["image", "https://cdn.example/hi-tea-offer.jpg"],
    ["audio", "https://cdn.example/hi-tea-offer.ogg"],
  ]);
  assert.equal(assets[4].json.caption, "Hi-Tea Friday offer - 15% off");
  const historyExpression = saveNode.parameters.jsonBody
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const saveHistory = new Function("$json", "$", `return (${historyExpression});`);
  const chatRecord = saveHistory(prepared, getNode);
  assert.deepEqual(chatRecord.botMedia.map(({ type, url }) => [type, url]), assets.map(({ json }) => [json.type, json.url]));

  const sendNode = workflow.nodes.find((node) => node.name === "Send menu pictures");
  const sendExpression = sendNode.parameters.jsonBody
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const createPayload = new Function("$json", `return (${sendExpression});`);
  assert.deepEqual(createPayload(assets[0].json).image, { link: "https://cdn.example/hi-tea.jpg" });
  assert.deepEqual(createPayload(assets[1].json).document, {
    link: "https://cdn.example/hi-tea.pdf",
    filename: "hi-tea.pdf",
  });
  assert.deepEqual(createPayload(assets[2].json).video, { link: "https://cdn.example/hi-tea.mp4" });
  assert.deepEqual(createPayload(assets[3].json).audio, { link: "https://cdn.example/hi-tea.ogg" });
  assert.deepEqual(createPayload(assets[4].json).image, {
    link: "https://cdn.example/hi-tea-offer.jpg",
    caption: "Hi-Tea Friday offer - 15% off",
  });
});

test("offer-only questions return and send only active offers for the selected service", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Hi-Tea Buffet offer lagi ha koi?",
    output: "Wrong full menu reply",
    menus: [
      {
        category: "Hi-Tea Buffet",
        whatsappText: "FULL HI-TEA MENU\nDaily Offer — Buy 5 Get 1 Free",
        media: {
          imageUrls: ["https://cdn.example/hi-tea-menu.jpg"],
          pdfUrls: ["https://cdn.example/hi-tea-menu.pdf"],
          videoUrl: "https://cdn.example/hi-tea-menu.mp4",
          voiceNoteUrl: "https://cdn.example/hi-tea-menu.ogg",
        },
        activeOffers: [{
          title: "Hi-Tea Daily Offer",
          discountText: "Buy 5 Get 1 Free",
          imageUrl: "https://cdn.example/hi-tea-offer.jpg",
          voiceNoteUrl: "https://cdn.example/hi-tea-offer.ogg",
        }],
      },
      {
        category: "Dinner Buffet",
        whatsappText: "Dinner menu",
        activeOffers: [{
          title: "Dinner Offer",
          discountText: "Wrong service offer",
          imageUrl: "https://cdn.example/dinner-offer.jpg",
        }],
      },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.mediaMode, "offers");
  assert.match(prepared.output, /Hi-Tea Daily Offer - Buy 5 Get 1 Free/);
  assert.doesNotMatch(prepared.output, /FULL HI-TEA MENU|Dinner Offer/);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => json.url), [
    "https://cdn.example/hi-tea-offer.jpg",
    "https://cdn.example/hi-tea-offer.ogg",
  ]);
});

test("offer-only questions do not substitute another service when none is active", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Hi-Tea Buffet offer?",
    output: "Dinner has a great offer",
    menus: [
      { category: "Hi-Tea Buffet", whatsappText: "Full Hi-Tea menu", activeOffers: [] },
      {
        category: "Dinner Buffet",
        activeOffers: [{ title: "Dinner offer", discountText: "Buy 5 Get 1 Free", imageUrl: "https://cdn.example/dinner.jpg" }],
      },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.mediaMode, "offers");
  assert.match(prepared.output, /no current active offer for Hi-Tea Buffet/i);
  assert.doesNotMatch(prepared.output, /Full Hi-Tea menu|Dinner offer/);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  assert.deepEqual(await collect({ first: () => ({ json: prepared }) }, getNode), []);
});

test("generic menu-picture requests do not use a service guessed by the AI", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Menu picture",
    output: "Here is the Dinner Buffet menu. ***SEND_DINNER_IMAGES***",
    menus: [
      { category: "Hi-Tea Buffet", whatsappText: "Hi-Tea details", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
      { category: "Dinner Buffet", whatsappText: "Dinner details", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
    ],
  });

  assert.equal(prepared.category, "");
  assert.match(prepared.output, /which service's menu/i);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  assert.deepEqual(await collect({ first: () => ({ json: prepared }) }, getNode), []);
});

test("generic menu-picture follow-ups use the most recent customer-requested service", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Can you send its picture?",
    output: "Here is the Dinner Buffet menu. ***SEND_DINNER_IMAGES***",
    recentChat: [
      { customerMessage: "Thanks" },
      { customerMessage: "Please share Hi-Tea Buffet details and pictures" },
    ],
    menus: [
      { category: "Hi-Tea Buffet", whatsappText: "Hi-Tea details", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
      { category: "Dinner Buffet", whatsappText: "Dinner details", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.output, "Hi-Tea details");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), ["https://cdn.example/hi-tea.jpg"]);
});

test("vague service-detail follow-ups infer the latest service and send its matching media", async () => {
  const recentChat = [{ customerMessage: "Please share Hi-Tea Buffet details" }];
  const userMessage = "Is mein kya kya milta hai?";
  const menus = [
    { category: "Hi-Tea Buffet", whatsappText: "Hi-Tea menu details", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
    { category: "Dinner Buffet", whatsappText: "Dinner menu details", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
  ];

  assert.equal(getSwitchResult(2, "Here is what is included.", userMessage, recentChat), true);
  const { prepared, getNode } = await prepareServiceMedia({ userMessage, output: "Here is what is included.", menus, recentChat });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.output, "Hi-Tea menu details");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => json.url), ["https://cdn.example/hi-tea.jpg"]);
});

test("vague offer questions infer the latest service but return only its active offer", async () => {
  const recentChat = [{ customerMessage: "Please share Hi-Tea Buffet details" }];
  const { prepared } = await prepareServiceMedia({
    userMessage: "Aur koi offer lagi hai?",
    output: "Here is the complete menu",
    recentChat,
    menus: [
      {
        category: "Hi-Tea Buffet",
        whatsappText: "Full Hi-Tea menu",
        activeOffers: [{ title: "Hi-Tea offer", discountText: "10% off", imageUrl: "https://cdn.example/hi-tea-offer.jpg" }],
      },
      {
        category: "Dinner Buffet",
        activeOffers: [{ title: "Dinner offer", discountText: "Buy 5 Get 1 Free" }],
      },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.mediaMode, "offers");
  assert.equal(prepared.output, "Hi-Tea offer - 10% off");
});

test("affirming a bot media offer sends the exact service media from recent context", async () => {
  const recentChat = [
    {
      customerMessage: "Voice picture video kaha ha?",
      botReply: "A voice note is available. Agar aap sunna chahen to bataiye ga.",
    },
    {
      customerMessage: "Hi tea buffet details share karna",
      botReply: "Hi-Tea menu details",
    },
  ];

  assert.equal(getSwitchResult(2, "The voice note is on its way.", "G send kro", recentChat), true);
  assert.equal(getSwitchResult(2, "Sure.", "G", [
    { customerMessage: "Hi tea buffet details", botReply: "Would you like to book Hi-Tea?" },
  ]), false);

  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "G send kro",
    output: "The voice note is on its way.",
    recentChat,
    menus: [
      {
        category: "Hi-Tea Buffet",
        whatsappText: "Hi-Tea details",
        media: {
          imageUrls: ["https://cdn.example/hi-tea.jpg"],
          videoUrl: "https://cdn.example/hi-tea.mp4",
          voiceNoteUrl: "https://cdn.example/hi-tea.ogg",
        },
      },
      { category: "Dinner Buffet", whatsappText: "Dinner details", media: { voiceNoteUrl: "https://cdn.example/dinner.ogg" } },
    ],
  });

  assert.equal(prepared.category, "Hi-Tea Buffet");
  assert.equal(prepared.mediaMode, "types");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => json.url), ["https://cdn.example/hi-tea.ogg"]);
});

test("A La Carte menu does not borrow media from the restaurant-reservation category", async () => {
  const values = {
    "Check AI reply (safety)": { output: "Menu attached. ***SEND_ALACARTE_IMAGES***" },
    "Load menus and prices": {
      data: [
        { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
        { category: "À la carte / Restaurant Reservation", media: { pdfUrls: ["https://cdn.example/restaurant.pdf"] } },
      ],
    },
    "Final customer message": { userMessage: "A La Carte menu please", fromNumber: "923001234567" },
  };
  const prepare = new AsyncFunction("$input", "$", prepNode.parameters.jsCode);
  const getNode = nodeLookup(values);
  const prepared = (await prepare({ first: () => ({ json: {} }) }, getNode))[0].json;

  assert.equal(prepared.category, "D'Fusion Revolving Restaurant: A La Carte Menu");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets, []);
});

test("A La Carte image markers cannot guess the service for a generic menu request", async () => {
  const values = {
    "Check AI reply (safety)": { output: "A La Carte menu is ready. ***SEND_ALACARTE_IMAGES***" },
    "Load menus and prices": {
      data: [{
        category: "D'Fusion Revolving Restaurant: A La Carte Menu",
        whatsappText: "D'Fusion menu",
        media: { imageUrls: ["https://cdn.example/dfusion.jpg"] },
      }],
    },
    "Final customer message": { userMessage: "Menu picture", fromNumber: "923001234567" },
    "Load customer bookings and payments": { data: { recentChat: [] } },
  };
  const prepare = new AsyncFunction("$input", "$", prepNode.parameters.jsCode);
  const getNode = nodeLookup(values);
  const prepared = (await prepare({ first: () => ({ json: {} }) }, getNode))[0].json;

  assert.equal(prepared.category, "");
  assert.match(prepared.output, /Would you like the D'Fusion A La Carte menu/i);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  assert.deepEqual(await collect({ first: () => ({ json: prepared }) }, getNode), []);
});

test("restaurant-reservation details and media use only that exact CRM category", async () => {
  const menus = [
    { category: "D'Fusion Revolving Restaurant: A La Carte Menu", whatsappText: "D'Fusion menu", media: { imageUrls: ["https://cdn.example/dfusion.jpg"] } },
    { category: "À la carte / Restaurant Reservation", whatsappText: "Restaurant reservation details", media: { imageUrls: ["https://cdn.example/reservation.jpg"] } },
  ];
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please share restaurant reservation details and pictures",
    output: "Here are the restaurant reservation details. ***SEND_ALACARTE_IMAGES***",
    menus,
  });

  assert.equal(prepared.category, "À la carte / Restaurant Reservation");
  assert.equal(prepared.output, "Restaurant reservation details");
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), ["https://cdn.example/reservation.jpg"]);
});

test("D'Fusion details do not borrow pictures from the restaurant-reservation category", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "A La Carte menu details and pictures",
    output: "Here are the A La Carte details. ***SEND_ALACARTE_IMAGES***",
    menus: [{
      category: "À la carte / Restaurant Reservation",
      media: { imageUrls: ["https://cdn.example/reservation.jpg"] },
    }],
  });

  assert.equal(prepared.category, "D'Fusion Revolving Restaurant: A La Carte Menu");
  assert.match(prepared.output, /menu is not available in the CRM/i);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets, []);
});

test("ambiguous buffet requests ask for the exact service instead of guessing its media", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Buffet menu ki pictures bhejein",
    output: "Here is the Dinner Buffet menu. ***SEND_DINNER_IMAGES***",
    menus: [
      { category: "Hi-Tea Buffet", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
      { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
    ],
  });

  assert.equal(prepared.category, "");
  assert.match(prepared.output, /kis service ka menu/i);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets, []);
});

test("numbered pictures are sent and recorded in ascending order", async () => {
  const menus = [{
    category: "Hi-Tea Buffet",
    media: {
      imageUrls: [
        "https://cdn.example/third.jpg",
        "https://cdn.example/first.jpg",
        "https://cdn.example/second.jpg",
      ],
      imageOrder: [3, 1, 2],
      pdfUrls: ["https://cdn.example/menu.pdf"],
    },
  }];
  const values = {
    "Load menus and prices": { data: menus },
    "Final customer message": { userMessage: "Show me Hi-Tea menu" },
  };
  const getNode = nodeLookup(values);
  const source = { category: "Hi-Tea Buffet", fromNumber: "923001234567", output: "Hi-Tea menu" };
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const sentAssets = await collect({ first: () => ({ json: source }) }, getNode);
  const expectedUrls = [
    "https://cdn.example/first.jpg",
    "https://cdn.example/second.jpg",
    "https://cdn.example/third.jpg",
    "https://cdn.example/menu.pdf",
  ];

  assert.deepEqual(sentAssets.map((item) => item.json.url), expectedUrls);

  const historyExpression = saveNode.parameters.jsonBody
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const saveHistory = new Function("$json", "$", `return (${historyExpression});`);
  const chatRecord = saveHistory(source, getNode);
  assert.deepEqual(chatRecord.botMedia.map((item) => item.url), expectedUrls);
});

test("menus without explicit picture numbers keep their existing order", async () => {
  const getNode = nodeLookup({
    "Load menus and prices": {
      data: [{
        category: "Hi-Tea Buffet",
        media: { imageUrls: ["https://cdn.example/first.jpg", "https://cdn.example/second.jpg"] },
      }],
    },
  });
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({
    first: () => ({ json: { category: "Hi-Tea Buffet", fromNumber: "923001234567" } }),
  }, getNode);

  assert.deepEqual(assets.map((item) => item.json.url), [
    "https://cdn.example/first.jpg",
    "https://cdn.example/second.jpg",
  ]);
});

test("missing menu pictures are explained in the customer's language", async () => {
  const menus = [
    { category: "Corporate", media: { imageUrls: [] } },
    { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
  ];
  const output = "Corporate menu ki pictures hamari team aapko bhej degi.";

  const english = await getMenuPictureReply({
    userMessage: "Corporate menu picture please",
    output,
    menus,
  });
  assert.match(english.output, /our team hasn't added pictures for this menu yet/);
  assert.doesNotMatch(english.output, /team.*send|team.*bhej/i);

  const romanUrdu = await getMenuPictureReply({
    userMessage: "Corporate menu ki picture bhejein",
    output,
    menus,
  });
  assert.match(romanUrdu.output, /Maazrat, is menu ki pictures/);

  const urdu = await getMenuPictureReply({
    userMessage: "\u06a9\u0627\u0631\u067e\u0648\u0631\u06cc\u0679 \u0645\u06cc\u0646\u0648 \u06a9\u06cc \u062a\u0635\u0648\u06cc\u0631 \u0628\u06be\u06cc\u062c\u06cc\u06ba",
    output,
    menus,
  });
  assert.ok(urdu.output.startsWith("\u0645\u0639\u0630\u0631\u062a"));
});

test("does not claim menu pictures are missing when that menu has an uploaded file", async () => {
  const output = "The Corporate menu pictures are ready to share.";
  const result = await getMenuPictureReply({
    userMessage: "Corporate menu picture please",
    output,
    menus: [{ category: "Corporate", media: { imageUrls: ["https://cdn.example/corporate.jpg"] } }],
  });

  assert.equal(result.output, output);
});

test("room pictures already configured on room types are not reported as missing", async () => {
  const output = "Room pictures are ready. ***SEND_ROOM_IMAGES***";
  const result = await getMenuPictureReply({
    userMessage: "Room picture",
    output,
    menus: [{ category: "Rooms", media: { imageUrls: [] } }],
    roomTypes: [{ name: "Deluxe Room", imageUrls: ["https://cdn.example/deluxe.jpg"] }],
  });

  assert.equal(result.output, output);
});

test("room details and picture requests route to the room media branch, but booking requests do not", () => {
  assert.equal(workflow.connections["Route the AI answer"].main[2][0].node, "Prepare service details with media");
  assert.equal(getSwitchResult(2, "Here are the room details.", "Please share room details"), true);
  assert.equal(getSwitchResult(2, "Here are the rooms.", "Room picture"), true);
  assert.equal(getSwitchResult(2, "I can help with that.", "Book a room"), false);
  assert.equal(getSwitchResult(2, "{\"action\":\"create_reminder\"}", "Remind me about room details tomorrow"), false);
  assert.equal(getSwitchResult(2, "Hello!", "Hi"), false);
});

test("room detail replies send one configured photo for every room type with matching details", async () => {
  const roomTypes = [
    {
      name: "Standard Room",
      baseRate: 13800,
      description: "Queen bed with standing shower.",
      amenities: ["Breakfast", "WiFi"],
      imageUrls: ["https://cdn.example/standard.jpg", "https://cdn.example/standard-extra.jpg"],
    },
    {
      name: "Deluxe Room",
      baseRate: 16500,
      description: "Master bed with private jacuzzi.",
      amenities: ["Breakfast"],
      imageUrls: ["https://cdn.example/deluxe.jpg"],
    },
  ];
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please share room details",
    output: "Wrong AI room pricing. ***SEND_ROOM_IMAGES***",
    roomTypes,
  });

  assert.equal(prepared.category, "Rooms");
  assert.match(prepared.output, /Standard Room/);
  assert.match(prepared.output, /Rs 13,800 \+ Tax per room \/ night/);
  assert.doesNotMatch(prepared.output, /Wrong AI room pricing/);
  assert.doesNotMatch(prepared.output, /SEND_ROOM_IMAGES/);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const sentAssets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(sentAssets.map((item) => item.json.url), [
    "https://cdn.example/standard.jpg",
    "https://cdn.example/deluxe.jpg",
  ]);
  assert.match(sentAssets[0].json.caption, /Standard Room/);
  assert.match(sentAssets[0].json.caption, /Rs 13,800/);
  assert.match(sentAssets[0].json.caption, /Queen bed with standing shower/);
  assert.match(sentAssets[1].json.caption, /Deluxe Room/);
  assert.match(sentAssets[1].json.caption, /Rs 16,500/);
  assert.match(sentAssets[1].json.caption, /private jacuzzi/);

  const historyExpression = saveNode.parameters.jsonBody
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const saveHistory = new Function("$json", "$", `return (${historyExpression});`);
  const chatRecord = saveHistory(prepared, getNode);
  assert.deepEqual(chatRecord.botMedia.map((item) => item.url), [
    "https://cdn.example/standard.jpg",
    "https://cdn.example/deluxe.jpg",
  ]);
});

test("all room photos are sent only when the customer asks for all", async () => {
  const roomTypes = [
    { name: "Standard Room", imageUrls: ["https://cdn.example/standard.jpg", "https://cdn.example/standard-extra.jpg"] },
    { name: "Deluxe Room", imageUrls: ["https://cdn.example/deluxe.jpg"] },
  ];
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please send all room pictures",
    output: "Here are room details",
    roomTypes,
  });

  assert.equal(prepared.sendAllRoomImages, true);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => json.url), [
    "https://cdn.example/standard.jpg",
    "https://cdn.example/standard-extra.jpg",
    "https://cdn.example/deluxe.jpg",
  ]);
});

test("room details include category media and offers even when no room photo is configured", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Please share room details",
    output: "Room details",
    menus: [{
      category: "Rooms",
      media: {
        pdfUrls: ["https://cdn.example/rooms.pdf"],
        videoUrl: "https://cdn.example/rooms.mp4",
        voiceNoteUrl: "https://cdn.example/rooms.ogg",
      },
      activeOffers: [{
        title: "Room offer",
        imageUrl: "https://cdn.example/room-offer.jpg",
        voiceNoteUrl: "https://cdn.example/room-offer.ogg",
      }],
    }],
    roomTypes: [{ name: "Standard Room", imageUrls: [] }],
  });

  assert.equal(prepared.category, "Rooms");
  assert.doesNotMatch(prepared.output, /team hasn't added photos/);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map(({ json }) => [json.type, json.url]), [
    ["document", "https://cdn.example/rooms.pdf"],
    ["video", "https://cdn.example/rooms.mp4"],
    ["audio", "https://cdn.example/rooms.ogg"],
    ["image", "https://cdn.example/room-offer.jpg"],
    ["audio", "https://cdn.example/room-offer.ogg"],
  ]);
});

test("service details include a localized note when no photos are configured", async () => {
  const { prepared } = await prepareServiceMedia({
    userMessage: "Please share room details",
    output: "We have three room types.",
    roomTypes: [{ name: "Standard Room", imageUrls: [] }],
  });

  assert.match(prepared.output, /team hasn't added photos for this service yet/);
});

test("requested service photos follow customer intent instead of a conflicting AI marker", async () => {
  const { prepared, getNode } = await prepareServiceMedia({
    userMessage: "Corporate menu picture please",
    output: "I will share the Hi-Tea pictures. ***SEND_HITEA_IMAGES***",
    menus: [
      { category: "Hi-Tea Buffet", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
      { category: "Corporate", media: { imageUrls: ["https://cdn.example/corporate.jpg"] } },
    ],
  });

  assert.equal(prepared.category, "Corporate");
  assert.doesNotMatch(prepared.output, /SEND_HITEA_IMAGES/);
  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), ["https://cdn.example/corporate.jpg"]);
});
