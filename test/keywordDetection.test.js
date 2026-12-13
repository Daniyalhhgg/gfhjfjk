const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_KEYWORD_LISTS } = require("../seeds/keywordSeed");
const { wordsOf, matchedWords } = require("../services/keywordService");
const { detectHumanRequest, DEFAULT_CUSTOM_HANDOFF_KEYWORDS } = require("../services/handoffDetection");

const lists = Object.fromEntries(DEFAULT_KEYWORD_LISTS.map((item) => [item.key, { ...item, active: true }]));
const has = (key, text) => matchedWords(String(text).toLowerCase(), wordsOf(lists, key)).length > 0;

test("every list the bot needs exists in three languages and is editable in the CRM", () => {
  for (const key of ["human_request", "send_request", "payment_proof_terms", "proof_received_words", "booking_confirm_words", "quote_accepted", "payment_claim", "affirm", "decline", "cannot_pay_now", "payment_words"]) {
    const list = lists[key];
    assert.ok(list, key);
    assert.ok(String(list.purpose).trim(), `${key} needs a purpose staff can read`);
    for (const language of ["en", "roman", "ur"]) assert.ok(Array.isArray(list.words[language]) && list.words[language].length, `${key} ${language}`);
  }
});

test("the words the hotel's customers really use are matched", () => {
  assert.ok(has("quote_accepted", "haan kar dein"));
  assert.ok(has("quote_accepted", "ٹھیک ہے"));
  assert.ok(has("payment_claim", "payment kar di hai"));
  assert.ok(has("payment_claim", "ادائیگی کر دی"));
  assert.ok(has("affirm", "ji"));
  assert.ok(has("decline", "nahi"));
  assert.ok(has("cannot_pay_now", "advance nahi"));
  assert.ok(has("payment_words", "advance Rs 3000 account par"));
  assert.ok(has("send_request", "please send the screenshot"));
  assert.ok(has("payment_proof_terms", "screenshot"));
  assert.ok(!has("quote_accepted", "booking kal karunga"));
  assert.ok(!has("payment_claim", "payment kab karni hai"));
});

test("a hand-off request is found from the list, in every language", () => {
  for (const message of ["I want a real person", "mujhe call karein", "کسی سے بات کرنی ہے", "insaan se baat"]) {
    assert.equal(detectHumanRequest(message, [], { lists }).priority, "high", message);
  }
  assert.equal(detectHumanRequest("hi tea ka rate kya hai", [], { lists }), null);
  assert.ok(DEFAULT_CUSTOM_HANDOFF_KEYWORDS.length > 20, "the hotel's own hand-off phrases are seed data, not code");
});

test("no word list is empty for a language the hotel writes in", () => {
  const roman = DEFAULT_KEYWORD_LISTS.filter((item) => !(item.words.roman || []).length).map((item) => item.key);
  assert.deepEqual(roman.filter((key) => !["english_markers", "language_request_en"].includes(key)), []);
});
