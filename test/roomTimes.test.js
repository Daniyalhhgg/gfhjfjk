const test = require("node:test");
const assert = require("node:assert/strict");
const Menu = require("../models/Menu");
const categoryService = require("../services/categoryService");
const roomTimes = require("../services/roomTimes");
const roomDefaults = require("../config/roomDefaults");

test.afterEach(() => roomTimes.clearRoomTimeCache());

test("the time a hotel writes for customers becomes a 24-hour booking time", () => {
  assert.equal(roomTimes.toClock24("2:00 PM"), "14:00");
  assert.equal(roomTimes.toClock24("2 pm"), "14:00");
  assert.equal(roomTimes.toClock24("02:30pm"), "14:30");
  assert.equal(roomTimes.toClock24("14:00"), "14:00");
  assert.equal(roomTimes.toClock24("12:00 AM"), "00:00");
  assert.equal(roomTimes.toClock24("12 pm"), "12:00");
  assert.equal(roomTimes.toClock24("noon"), null, "words are not guessed");
  assert.equal(roomTimes.toClock24("25:00"), null);
  assert.equal(roomTimes.toClock24(""), null);
});

test("the check-in time comes from the room service's own menu", async () => {
  const original = { load: categoryService.loadCategories, find: Menu.findOne };
  categoryService.loadCategories = async () => [{ name: "Guest Rooms", kind: "room" }, { name: "Hi-Tea", kind: "slot" }];
  Menu.findOne = (query) => {
    assert.equal(query.category, "Guest Rooms", "it reads the hotel's own room service, whatever it is called");
    return { select: () => ({ lean: async () => ({ roomCheckInTime: "1:00 PM", roomCheckOutTime: "11:00 AM" }) }) };
  };
  try {
    roomTimes.clearRoomTimeCache();
    assert.deepEqual(await roomTimes.roomClockTimes("h"), { checkIn: "13:00", checkOut: "11:00" });
    assert.equal(await roomTimes.roomCheckInBookingTime("h", roomDefaults.checkInTime), "13:00");
  } finally {
    categoryService.loadCategories = original.load;
    Menu.findOne = original.find;
  }
});

test("with no room service or no time saved, the fallback is used and nothing is invented", async () => {
  const original = { load: categoryService.loadCategories, find: Menu.findOne };
  categoryService.loadCategories = async () => [{ name: "Hi-Tea", kind: "slot" }];
  try {
    roomTimes.clearRoomTimeCache();
    assert.equal(await roomTimes.roomCheckInBookingTime("h", roomDefaults.checkInTime), roomDefaults.checkInTime);
    categoryService.loadCategories = async () => [{ name: "Rooms", kind: "room" }];
    Menu.findOne = () => ({ select: () => ({ lean: async () => ({ roomCheckInTime: "" }) }) });
    roomTimes.clearRoomTimeCache();
    assert.equal(await roomTimes.roomCheckInBookingTime("h", "15:00"), "15:00");
  } finally {
    categoryService.loadCategories = original.load;
    Menu.findOne = original.find;
  }
});

test("a database failure never stops a room booking", async () => {
  const original = categoryService.loadCategories;
  categoryService.loadCategories = async () => { throw new Error("database down"); };
  try {
    roomTimes.clearRoomTimeCache();
    assert.equal(await roomTimes.roomCheckInBookingTime("h", "15:00"), "15:00");
  } finally { categoryService.loadCategories = original; }
});
