const test = require("node:test");
const assert = require("node:assert/strict");

// A seed that cannot even load stops the server at start, so every seed file must load.
test("every seed file loads and exports its functions", () => {
  assert.equal(typeof require("../seeds/weddingSeed").seedWeddingData, "function");
  assert.equal(typeof require("../seeds/buffetMenus").seedBuffetMenus, "function");
  assert.equal(typeof require("../seeds/roomStaycation").seedRoomStaycationMenu, "function");
  assert.equal(typeof require("../seeds/categorySeed").seedCategories, "function");
  assert.equal(typeof require("../seeds").runSeeds, "function");
});
