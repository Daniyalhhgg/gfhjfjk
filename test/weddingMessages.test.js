// HANDOVER 5.B.2: the wedding enquiry texts are message templates (staff edit them on Bot Messages & Words) and read
// exactly as they did when they were written in controllers/weddingController.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const MessageTemplate = require("../models/MessageTemplate");
const Setting = require("../models/Setting");
const { clearTemplateCache } = require("../services/messageTemplates");
const msgs = require("../services/weddingMessages");
const TEMPLATES = require("../seeds/data/message-templates.json");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
let saved = [];
test.beforeEach(() => {
  saved = [];
  MessageTemplate.find = () => ({ lean: async () => saved });
  Setting.findOne = () => ({ select: () => ({ lean: async () => null }), lean: async () => null });
  clearTemplateCache();
});

test("every wedding template exists in English, Roman Urdu and Urdu and declares its placeholders", () => {
  const wedding = TEMPLATES.filter((item) => item.key.startsWith("wedding_") || item.key.startsWith("list_"));
  assert.ok(wedding.length >= 45);
  for (const item of wedding) {
    for (const lang of ["en", "roman", "ur"]) assert.ok(String(item.texts[lang] || "").trim(), `${item.key} has no ${lang} text`);
    const used = new Set(Object.values(item.texts).flatMap((text) => [...text.matchAll(/\{\{\s*([A-Z_]+)\s*\}\}/g)].map((match) => match[1])));
    assert.deepEqual([...used].sort(), [...item.placeholders].sort(), `${item.key} placeholders`);
  }
});

test("each of the ten wedding questions has its template", () => {
  const source = read("controllers/weddingController.js");
  const keys = [...source.matchAll(/\{ key: "([a-zA-Z]+)", prompt:/g)].map((match) => match[1]);
  assert.equal(keys.length, 10);
  for (const key of keys) assert.ok(TEMPLATES.some((item) => item.key === `wedding_question_${key}`), key);
});

test("the questions and the hand-off read as before, and an unknown language gets English", async () => {
  assert.equal(await msgs.question("guests", "roman"), "Taqreeban kitne guests honge?");
  assert.equal(await msgs.question("guests", "ur"), "تقریباً کتنے مہمان ہوں گے؟");
  assert.equal(await msgs.question("weddingDate", "xx"), "What is your preferred wedding date? Please use YYYY-MM-DD.");
  assert.equal(await msgs.handoff("roman"), "Main aapki wedding enquiry mein madad ke liye customer service team se rabta karwa raha/rahi hoon. Meherbani karke thora intezar karein.");
});

test("a text staff changed in the CRM is used", async () => {
  saved = [{ key: "wedding_question_guests", active: true, texts: { en: "How many guests are you expecting?", roman: "", ur: "" } }];
  clearTemplateCache();
  assert.equal(await msgs.question("guests", "en"), "How many guests are you expecting?");
});

test("lists use the customer's comma, semicolon and word for and", async () => {
  const halls = [{ hallName: "Grand", capacity: 500 }, { hallName: "Rose", capacity: 200 }];
  const packages = [{ name: "Gold", pricePerPerson: 2500 }];
  const base = { date: "2026-09-05", available: halls, alternatives: [], packages, offerPrice: 1899, perks: { hallWaiver: true, freeRoom: true } };
  assert.equal(await msgs.detailsSaved(base, "en"),
    "Thank you — I have saved your wedding details. Available halls for 2026-09-05: Grand (capacity 500), Rose (capacity 200). Wedding menus: Gold Rs 2500/guest. Grandest Wedding Offer starts at Rs 1899 + tax; eligible perks: hall rental waived, complimentary standard room for the couple (subject to availability). Reply with your preferred hall and wedding menu.");
  assert.equal(await msgs.detailsSaved({ ...base, perks: {} }, "ur"),
    "شکریہ، آپ کی شادی کی تفصیلات محفوظ ہوگئی ہیں۔ 2026-09-05 کے لیے دستیاب ہال: Grand (گنجائش 500)، Rose (گنجائش 200)۔ ویڈنگ مینو: Gold Rs 2500/guest۔ گرینڈیسٹ ویڈنگ آفر 1899 روپے + ٹیکس سے شروع ہوتا ہے۔ اب اپنا پسندیدہ ہال اور ویڈنگ مینو منتخب کرکے بھیج دیں۔");
  const alternatives = [{ date: "2026-09-07", halls: [{ hallName: "Grand" }, { hallName: "Rose" }] }, { date: "2026-09-08", halls: [{ hallName: "Grand" }] }];
  assert.equal(await msgs.detailsSaved({ ...base, available: [], alternatives, perks: {} }, "roman"),
    "Shukriya, aapki wedding details save ho gayi hain. 2026-09-05 par koi matching hall available nahi. Alternate dates: 2026-09-07 (Grand, Rose); 2026-09-08 (Grand). Wedding menus: Gold Rs 2500/guest. Grandest Wedding Offer Rs 1899 + tax se shuru hota hai. Meherbani karke alternate date, hall aur menu choose karein.");
  assert.equal(await msgs.chooseMissing({ halls: [{ hallName: "Grand" }], packages: [{ name: "Gold", pricePerPerson: 2500 }] }, "roman"),
    "Quote banane ke liye bas hall (Grand) aur wedding menu (Gold · Rs 2,500/guest) choose kar dein.");
  assert.equal(await msgs.chooseDateHallMenu(["2026-09-05", "2026-09-07"], "ur"),
    "براہِ کرم ان تاریخوں میں سے ایک تاریخ، ہال اور ویڈنگ مینو منتخب کریں: 2026-09-05، 2026-09-07۔");
});

test("the payment message puts the account lines on their own lines (the old text sent a literal \\n)", async () => {
  const text = await msgs.paymentRequest({ quotation: { advancePercent: 20, advanceRequired: 150000 } }, { bankName: "Bank X", accountTitle: "Hotel" }, "en");
  assert.equal(text, "Thank you, your wedding quotation is accepted. The booking is pending, not confirmed. Please pay the 20% advance of Rs 150,000.\nBank: Bank X\nAccount title: Hotel\nAfter payment, send the screenshot here on WhatsApp. Our CS team will verify it and contact you; staff will confirm the booking after verification.");
  assert.equal(text.includes("\\n"), false);
});

test("the confirmation sent when staff confirm a wedding reads as before", async () => {
  const booking = { customerLanguage: "ur", answers: { weddingDate: "2026-09-05" }, hallName: "Grand", quotation: { advancePercent: 0 } };
  assert.equal(await msgs.confirmation(booking), [
    "محترم/محترمہ گاہک،", "", "Hotel d'GATES میں آپ کی شادی کی بکنگ کنفرم ہوگئی ہے۔", "تقریب: شادی", "ہال: Grand", "تاریخ: 2026-09-05",
    "وقت: As agreed", "مہمان: As agreed", "مینو: As agreed", "ایڈوانس درکار نہیں: 0 روپے", "شکریہ، تقریب کی حتمی تیاریوں کے لیے ہماری ٹیم آپ سے رابطہ کرے گی۔",
  ].join("\n"));
  const paid = { customerLanguage: "en", customerName: "Sara", answers: { eventType: "Walima", weddingDate: "2026-09-05", startTime: "7 pm", endTime: "11 pm" }, hallName: "Grand", selectedMenuName: "Gold", quotation: { advancePercent: 20, advanceRequired: 150000, guests: 300 } };
  assert.equal(await msgs.confirmation(paid), [
    "Dear Sara,", "", "Your wedding booking at Hotel d'GATES is confirmed.", "Event: Walima", "Hall: Grand", "Date: 2026-09-05", "Time: 7 pm - 11 pm",
    "Guests: 300", "Menu: Gold", "Advance verified: Rs 150,000", "", "Thank you for choosing Hotel d'GATES. We look forward to celebrating with you.",
  ].join("\n"));
});

test("the wedding controller holds no customer text in Urdu or Roman Urdu any more", () => {
  const source = read("controllers/weddingController.js");
  assert.doesNotMatch(source, /[؀-ۿ]/, "no Urdu script");
  assert.doesNotMatch(source, /\b(Shukriya|Meherbani|Maazrat|aapki|aapka)\b/, "no Roman Urdu");
  assert.match(source, /weddingMessages\.question\(QUESTIONS\[booking\.currentQuestionIndex\]\.key/);
});
