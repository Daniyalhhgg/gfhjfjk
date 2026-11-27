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
const collectNode = workflow.nodes.find((node) => node.name === "Collect menu pictures");
const saveNode = workflow.nodes.find((node) => node.name === "Save menu chat in history");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const nodeLookup = (values) => (name) => ({ first: () => ({ json: values[name] || {} }) });
const getSwitchResult = (ruleIndex, output, userMessage) => {
  const expression = route.parameters.rules.values[ruleIndex].conditions.conditions[0].leftValue
    .replace(/^=\{\{\s*/, "")
    .replace(/\s*\}\}$/, "");
  const evaluate = new Function("$json", "$", `return (${expression});`);
  return evaluate({ output }, nodeLookup({
    "Final customer message": { userMessage },
  }));
};

test("A La Carte requests cannot enter the Dinner Buffet media route", () => {
  const oldMarker = "Text reply. ***SEND_DINNER_IMAGES***";
  const hiTeaMarker = "Text reply. ***SEND_HITEA_IMAGES***";
  const newMarker = "Text reply. ***SEND_ALACARTE_IMAGES***";

  assert.equal(getSwitchResult(2, hiTeaMarker, "Send your Ala carte menu"), false);
  assert.equal(getSwitchResult(3, oldMarker, "Send your Ala carte menu"), false);
  assert.equal(getSwitchResult(7, oldMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(7, hiTeaMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(7, newMarker, "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(7, "Here is the menu.", "Send your Ala carte menu"), true);
  assert.equal(getSwitchResult(3, oldMarker, "Send your dinner buffet menu"), true);
  assert.equal(getSwitchResult(7, oldMarker, "Send your dinner buffet menu"), false);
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
