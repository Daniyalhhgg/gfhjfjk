// Starting word lists for the bot (step P4.3). Staff can change every list on Bot > Keywords; this file only creates
// lists that do not exist yet and never overwrites what staff saved.
const KeywordList = require("../models/KeywordList");
const { DEFAULT_RESTAURANT_ID } = require("../config/tenant");

const EXTRA_KEYWORD_LISTS = require("./data/keyword-lists-extra.json");

const DEFAULT_KEYWORD_LISTS = [
  {
    "key": "roman_urdu_strong",
    "purpose": "Words that only appear in Roman Urdu. Two different ones in a message mean the customer writes Roman Urdu.",
    "words": {
      "en": [],
      "roman": [
        "hai",
        "hain",
        "kya",
        "kar",
        "karo",
        "chahiye",
        "mujhe",
        "aap",
        "apko",
        "aapki",
        "aapka",
        "nahi",
        "bhi",
        "mera",
        "meri",
        "bata",
        "batao",
        "bhej",
        "bhejo",
        "karein",
        "raha",
        "rahi",
        "theek",
        "haan",
        "shukriya",
        "kitna",
        "kitne",
        "kitni",
        "bachay",
        "bachey",
        "bache",
        "log",
        "kal",
        "abhi",
        "chahte",
        "chahta",
        "chahti",
        "hum",
        "humein",
        "kab",
        "kaise",
        "kahan",
        "wala",
        "wali",
        "liye",
        "lagega",
        "hoga",
        "hogi",
        "dena",
        "dein",
        "sahi"
      ],
      "ur": []
    }
  },
  {
    "key": "english_markers",
    "purpose": "Common English words. Two different ones in a sentence of three or more words mean the customer writes English.",
    "words": {
      "en": [
        "the",
        "is",
        "are",
        "am",
        "i",
        "we",
        "you",
        "want",
        "would",
        "like",
        "please",
        "book",
        "booking",
        "table",
        "for",
        "can",
        "how",
        "much",
        "what",
        "price",
        "have",
        "need",
        "with",
        "and",
        "to",
        "my",
        "your",
        "any",
        "available",
        "date",
        "time",
        "thanks",
        "thank",
        "hello",
        "hi",
        "do",
        "does",
        "there",
        "will",
        "this",
        "that",
        "of",
        "on",
        "at",
        "me",
        "tell",
        "about"
      ],
      "roman": [],
      "ur": []
    }
  },
  {
    "key": "language_request_roman",
    "purpose": "Phrases where a customer asks the bot to write in Roman Urdu.",
    "words": {
      "en": [
        "roman urdu",
        "reply in roman",
        "roman script"
      ],
      "roman": [
        "roman mein",
        "roman me",
        "roman urdu mein",
        "roman urdu me"
      ],
      "ur": []
    }
  },
  {
    "key": "language_request_ur",
    "purpose": "Phrases where a customer asks the bot to write in Urdu script.",
    "words": {
      "en": [
        "urdu script",
        "reply in urdu",
        "in urdu please",
        "urdu please"
      ],
      "roman": [
        "urdu mein",
        "urdu me",
        "urdu likho",
        "urdu main"
      ],
      "ur": [
        "اردو میں",
        "اردو لکھیں",
        "اردو میں لکھیں"
      ]
    }
  },
  {
    "key": "language_request_en",
    "purpose": "Phrases where a customer asks the bot to write in English.",
    "words": {
      "en": [
        "english please",
        "in english",
        "reply in english",
        "speak english",
        "english only"
      ],
      "roman": [
        "english mein",
        "english me",
        "english main",
        "angrezi mein"
      ],
      "ur": [
        "انگلش میں",
        "انگریزی میں"
      ]
    }
  },
  {
    "key": "number_words",
    "purpose": "Number words for guest counts, written as word=number. Used to read answers such as 'dono' (2) or 'koi nahi' (0).",
    "words": {
      "en": [
        "zero=0",
        "one=1",
        "two=2",
        "three=3",
        "four=4",
        "five=5",
        "six=6",
        "seven=7",
        "eight=8",
        "nine=9",
        "ten=10",
        "eleven=11",
        "twelve=12",
        "both=2",
        "none=0",
        "no=0"
      ],
      "roman": [
        "sifar=0",
        "koi nahi=0",
        "nahi=0",
        "aik=1",
        "ek=1",
        "do=2",
        "dono=2",
        "teen=3",
        "teeno=3",
        "char=4",
        "chaar=4",
        "panch=5",
        "paanch=5",
        "chay=6",
        "che=6",
        "saat=7",
        "aath=8",
        "nau=9",
        "das=10",
        "gyarah=11",
        "barah=12"
      ],
      "ur": [
        "صفر=0",
        "کوئی نہیں=0",
        "نہیں=0",
        "ایک=1",
        "دو=2",
        "دونوں=2",
        "تین=3",
        "تینوں=3",
        "چار=4",
        "پانچ=5",
        "چھ=6",
        "سات=7",
        "آٹھ=8",
        "نو=9",
        "دس=10",
        "گیارہ=11",
        "بارہ=12"
      ]
    }
  }
].concat(EXTRA_KEYWORD_LISTS);

async function seedKeywordLists(restaurantId = DEFAULT_RESTAURANT_ID) {
  for (const item of DEFAULT_KEYWORD_LISTS) {
    await KeywordList.updateOne({ restaurantId, key: item.key }, { $setOnInsert: { restaurantId, ...item, active: true } }, { upsert: true });
  }
}

module.exports = { DEFAULT_KEYWORD_LISTS, seedKeywordLists };
