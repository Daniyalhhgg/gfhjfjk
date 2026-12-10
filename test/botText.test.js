const test = require("node:test");
const assert = require("node:assert/strict");
const CustomerLanguage = require("../models/CustomerLanguage");
const KeywordList = require("../models/KeywordList");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const hotelConfig = require("../services/hotelConfig");
const keywords = require("../services/keywordService");
const language = require("../services/languageService");
const templates = require("../services/messageTemplates");
const { DEFAULT_KEYWORD_LISTS } = require("../seeds/keywordSeed");
const { DEFAULT_TEMPLATES } = require("../seeds/messageTemplateSeed");

// The hotel settings come from a stand-in so no database is needed.
Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { defaultLanguage: "en" } }) }) });
const lists = Object.fromEntries(DEFAULT_KEYWORD_LISTS.map((item) => [item.key, { ...item, active: true }]));

// A small in-memory stand-in for the language collection.
const memory = new Map();
const fakeStore = () => {
  memory.clear();
  CustomerLanguage.findOne = (query) => ({ lean: async () => memory.get(query.phone) || null });
  CustomerLanguage.findOneAndUpdate = (query, update) => ({
    lean: async () => {
      const row = { ...(memory.get(query.phone) || {}), phone: query.phone, ...update.$set };
      memory.set(query.phone, row);
      return row;
    },
  });
  KeywordList.find = () => ({ lean: async () => [] });
  keywords.clearKeywordCache();
};

const detect = (text) => language.detectFromText(text, lists).language;

test("each message is judged to the language the customer wrote", () => {
  const table = [
    ["I want to book a table for four people", "en"],
    ["What is the price of the dinner buffet?", "en"],
    ["Hello, are there any rooms available this weekend", "en"],
    ["Can you tell me about the wedding package please", "en"],
    ["Thank you, I will book it for my family", "en"],
    ["Do you have a pool and how much is it", "en"],
    ["I need the date and time for hi tea", "en"],
    ["please send the menu for this week", "en"],
    ["kya aap ka dinner buffet hai", "roman"],
    ["mujhe kal ke liye booking chahiye", "roman"],
    ["hi tea ka rate kitna hai", "roman"],
    ["aap ki payment mil gayi hai theek hai", "roman"],
    ["bachay bhi aa rahe hain", "roman"],
    ["shukriya bhai, mera kaam ho gaya", "roman"],
    ["humein 7 log ke liye table chahiye", "roman"],
    ["kab tak booking ho sakti hai", "roman"],
    ["ڈنر بفے کی قیمت کیا ہے", "ur"],
    ["مجھے کل کے لیے بکنگ چاہیے", "ur"],
    ["شکریہ", "ur"],
    ["السلام علیکم", "ur"],
    ["ok", null], ["7", null], ["12 jan", null], ["👍", null], ["thanks", null], ["yes", null], ["hi", null], ["main aa raha hun", null],
    ["do bachay", null], ["", null], ["   ", null], ["15/12/2026", null], ["ji", null], ["hello", null], ["2 adults", null],
    ["English please", "en"], ["reply in english", "en"], ["english mein baat karo", "en"],
    ["urdu mein likho", "ur"], ["Urdu please", "ur"], ["اردو میں لکھیں", "ur"],
    ["roman urdu mein", "roman"], ["roman me bhejo", "roman"],
    ["I would like to know the timing", "en"],
    ["Can I get the menu and the price", "en"],
    ["What are your charges for the wedding", "en"],
    ["tell me about the rooms", "en"],
    ["how much for the pool", "en"],
    ["mera naam Ali hai aur mujhe booking karni hai", "roman"],
    ["Is the hall available on Sunday for the wedding", "en"],
    ["we are 10 people and we want to book", "en"],
    ["bachay ke liye kya rate hai", "roman"],
    ["aap ka shukriya, kal milte hain", "roman"],
    ["kitne log aa sakte hain", "roman"],
  ];
  assert.ok(table.length >= 50);
  for (const [text, expected] of table) assert.equal(detect(text), expected, `"${text}"`);
});

test("a Roman Urdu conversation followed by a short reply stays Roman Urdu", async () => {
  fakeStore();
  const phone = "923001112233";
  assert.equal((await language.resolveLanguage({ phone, text: "kya aap ka dinner buffet hai" })).language, "roman");
  for (const text of ["ok", "7", "12 jan", "thanks", "👍"]) assert.equal((await language.resolveLanguage({ phone, text })).language, "roman", text);
  assert.equal((await language.resolveLanguage({ phone, text: "", mediaType: "image" })).language, "roman");
  assert.equal((await language.resolveLanguage({ phone, text: "", mediaType: "audio" })).language, "roman");
});

test("the first message uses the hotel default language when nothing is clear, and a clear message changes it", async () => {
  fakeStore();
  const first = await language.resolveLanguage({ phone: "923004445566", text: "ok" });
  assert.equal(first.source, "default");
  const next = await language.resolveLanguage({ phone: "923004445566", text: "What is the price of the dinner buffet?" });
  assert.equal(next.language, "en");
  assert.equal(next.source, "detected");
});

test("a language the customer asked for stays until they ask again, and staff can set it", async () => {
  fakeStore();
  const phone = "923007778899";
  await language.resolveLanguage({ phone, text: "kya aap ka dinner buffet hai" });
  assert.equal((await language.resolveLanguage({ phone, text: "English please" })).language, "en");
  assert.equal((await language.resolveLanguage({ phone, text: "mujhe kal ke liye booking chahiye" })).language, "en");
  assert.equal((await language.resolveLanguage({ phone, text: "urdu mein likho" })).language, "ur");
  await language.setLanguage({ phone, language: "roman" });
  const after = await language.resolveLanguage({ phone, text: "شکریہ" });
  assert.equal(after.language, "roman");
  assert.equal(after.source, "staff");
  await assert.rejects(() => language.setLanguage({ phone, language: "fr" }), (error) => error.code === "LANGUAGE_INVALID");
});

test("a word added to a list is found, and an inactive list finds nothing", () => {
  const custom = { ...lists, roman_urdu_strong: { ...lists.roman_urdu_strong, words: { en: [], roman: ["zaroor", "bilkul"], ur: [] } } };
  assert.equal(language.detectFromText("zaroor bilkul", custom).language, "roman");
  const off = { ...lists, roman_urdu_strong: { ...lists.roman_urdu_strong, active: false } };
  assert.equal(language.detectFromText("kya aap ka dinner buffet hai", off).language, null);
});

test("word lists are cleaned and limited when saved", () => {
  const result = keywords.validateKeywordInput({ words: { en: [" Hello ", "hello", ""], roman: ["Kya"], ur: [] } });
  assert.deepEqual(result.words.en, ["hello"]);
  assert.throws(() => keywords.validateKeywordInput({ words: { en: ["x".repeat(81)] } }), (error) => error.code === "KEYWORD_LIST_INVALID");
});

test("message templates fill placeholders and fall back when a translation is missing", async () => {
  MessageTemplate.find = () => ({ lean: async () => [
    { key: "custom_hello", texts: { en: "Hello {{NAME}}", roman: "", ur: "" }, duty: "conversation", active: true },
    { key: "switched_off", texts: { en: "x" }, duty: "conversation", active: false },
  ] });
  templates.clearTemplateCache();
  const ok = await templates.renderMessage("custom_hello", "en", { NAME: "Sara" });
  assert.equal(ok.text, "Hello Sara");
  const fallback = await templates.renderMessage("custom_hello", "ur", { NAME: "Sara" });
  assert.equal(fallback.text, "Hello Sara");
  assert.equal(fallback.language, "en");
  await assert.rejects(() => templates.renderMessage("switched_off", "en"), (error) => error.code === "TEMPLATE_MISSING");
  await assert.rejects(() => templates.renderMessage("no_such_key", "en"), (error) => error.code === "TEMPLATE_MISSING");
});

test("every starting template has all three languages and every list has words", () => {
  for (const item of DEFAULT_TEMPLATES) {
    for (const lang of ["en", "roman", "ur"]) assert.ok(String(item.texts[lang]).trim(), `${item.key} ${lang}`);
  }
  for (const item of DEFAULT_KEYWORD_LISTS) {
    assert.ok(["en", "roman", "ur"].some((lang) => item.words[lang].length), item.key);
  }
});

test("the starting templates render in each language", async () => {
  MessageTemplate.find = () => ({ lean: async () => [] });
  templates.clearTemplateCache();
  for (const item of DEFAULT_TEMPLATES) {
    for (const lang of ["en", "roman", "ur"]) assert.equal((await templates.renderMessage(item.key, lang)).language, lang);
  }
});

test("code that must answer at once reads the language from the word lists and keeps the old language for short replies", () => {
  assert.equal(language.detectLanguageNow("mujhe booking chahiye please", "en"), "roman");
  assert.equal(language.detectLanguageNow("I would like to book a table for dinner", "roman"), "en");
  assert.equal(language.detectLanguageNow("ok", "roman"), "roman");
  assert.equal(language.detectLanguageNow("", "ur"), "ur");
  assert.equal(language.detectLanguageNow("مجھے بکنگ چاہیے", "en"), "ur");
});
