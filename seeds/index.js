// Starting data for a hotel. Every seed only creates what is missing and never overwrites what staff changed,
// so running them again is safe. Run on demand with: npm run seed
// The server also runs them at start unless SEED_ON_START=false is set.
const { seedCategories } = require("./categorySeed");
const { seedKeywordLists } = require("./keywordSeed");
const { seedMessageTemplates } = require("./messageTemplateSeed");
const { seedWeddingData } = require("./weddingSeed");
const { seedBuffetMenus } = require("./buffetMenus");
const { seedRoomStaycationMenu } = require("./roomStaycation");

async function runSeeds() {
  await seedWeddingData();
  await seedBuffetMenus();
  await seedRoomStaycationMenu();
  await seedCategories();
  await seedKeywordLists();
  await seedMessageTemplates();
}

const seedOnStart = () => String(process.env.SEED_ON_START || "true").trim().toLowerCase() !== "false";

module.exports = { runSeeds, seedOnStart };

if (require.main === module) {
  require("dotenv").config();
  const mongoose = require("mongoose");
  if (!process.env.MONGODB_URI) { console.error("MONGODB_URI is required"); process.exit(1); }
  mongoose.connect(process.env.MONGODB_URI)
    .then(runSeeds)
    .then(() => { console.log("Seeds finished. Existing data was left unchanged."); return mongoose.disconnect(); })
    .catch((error) => { console.error(`Seed failed: ${error.message}`); process.exit(1); });
}
