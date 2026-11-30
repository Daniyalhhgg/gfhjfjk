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
const getSwitchResult = (ruleIndex, output, userMessage) => {
  const expression = route.parameters.rules.values[ruleIndex].conditions.conditions[0].leftValue
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const evaluate = new Function("$json", "$", `return (${expression});`);
  return evaluate({ output }, nodeLookup({
    "Final customer message": { userMessage },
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
});

test("A La Carte menu media comes from the matching CRM category only", async () => {
  const menus = [
    { category: "Hi-Tea Buffet", media: { imageUrls: ["https://cdn.example/hi-tea.jpg"] } },
    { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
    {
      category: "D'Fusion Revolving Restaurant: A La Carte Menu",
      media: {
        imageUrls: ["https://cdn.example/ala-carte.png"],
        pdfUrls: ["https://cdn.example/ala-carte.pdf"],
      },
    },
  ];
  const values = {
    "Check AI reply (safety)": { output: "A La Carte menu is on its way. ***SEND_ALACARTE_IMAGES***" },
    "Load menus and prices": { data: menus },
    "Final customer message": { fromNumber: "923001234567" },
  };
  const getNode = nodeLookup(values);
  const prepare = new AsyncFunction("$input", "$", prepNode.parameters.jsCode);
  const prepared = (await prepare({ first: () => ({ json: {} }) }, getNode))[0].json;

  assert.equal(prepared.category, "D'Fusion Revolving Restaurant: A La Carte Menu");
  assert.equal(prepared.output, "A La Carte menu is on its way.");

  const collect = new AsyncFunction("$input", "$", collectNode.parameters.jsCode);
  const assets = await collect({ first: () => ({ json: prepared }) }, getNode);
  assert.deepEqual(assets.map((item) => item.json.url), [
    "https://cdn.example/ala-carte.png",
    "https://cdn.example/ala-carte.pdf",
  ]);
  assert.deepEqual(assets.map((item) => item.json.type), ["image", "document"]);
});

test("A La Carte media falls back only to the alternate A La Carte CRM category", async () => {
  const values = {
    "Check AI reply (safety)": { output: "Menu attached. ***SEND_ALACARTE_IMAGES***" },
    "Load menus and prices": {
      data: [
        { category: "Dinner Buffet", media: { imageUrls: ["https://cdn.example/dinner.jpg"] } },
        { category: "À la carte / Restaurant Reservation", media: { pdfUrls: ["https://cdn.example/restaurant.pdf"] } },
      ],
    },
    "Final customer message": { fromNumber: "923001234567" },
  };
  const prepare = new AsyncFunction("$input", "$", prepNode.parameters.jsCode);
  const prepared = (await prepare({ first: () => ({ json: {} }) }, nodeLookup(values)))[0].json;

  assert.equal(prepared.category, "À la carte / Restaurant Reservation");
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

test("room detail replies send one matching photo with each room type's details", async () => {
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
    output: "We have Standard and Deluxe room types. ***SEND_ROOM_IMAGES***",
    roomTypes,
  });

  assert.equal(prepared.category, "Rooms");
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
