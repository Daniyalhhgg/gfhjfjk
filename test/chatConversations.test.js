// P8.6: the WhatsApp Chats inbox lists one row per conversation, a page at a time.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Chat = require("../models/Chat");
const { listConversations, readQuery } = require("../services/chatConversations");

test("the query is read safely: page, size limit, filter and search", () => {
  assert.deepEqual(readQuery({}), { page: 1, pageSize: 30, search: "", filter: "all" });
  assert.deepEqual(readQuery({ page: "-3", pageSize: "100000", filter: "drop table", search: "  Sara  " }), { page: 1, pageSize: 100, search: "Sara", filter: "all" });
  assert.equal(readQuery({ filter: "needs_reply" }).filter, "needs_reply");
});

test("rows are grouped per customer, newest first, and a customer's last word means it needs a reply", async (t) => {
  const original = Chat.aggregate;
  let pipeline;
  Chat.aggregate = async (stages) => {
    pipeline = stages;
    return [{ items: [
      { _id: "923001112223", customerName: "Sara", lastAt: new Date("2026-12-11T10:00:00Z"), lastSender: "customer", lastCustomerMessage: "Kal 7 log", lastBotReply: "", lastMessageType: "text", messages: 4 },
      { _id: "923004445556", customerName: "", lastAt: new Date("2026-12-10T10:00:00Z"), lastSender: "bot", lastCustomerMessage: "", lastBotReply: "Shukriya", lastMessageType: "text", messages: 2 },
    ], total: [{ value: 41 }] }];
  };
  t.after(() => { Chat.aggregate = original; });

  const result = await listConversations("hotel-1", { page: "2", pageSize: "20", filter: "needs_reply", search: "0300-111 (x" });
  assert.equal(result.total, 41);
  assert.deepEqual(result.items.map((row) => [row.customerPhone, row.needsReply, row.lastText]), [["923001112223", true, "Kal 7 log"], ["923004445556", false, "Shukriya"]]);
  assert.equal(pipeline[0].$match.restaurantId, "hotel-1");
  assert.ok(pipeline.some((stage) => stage.$match && stage.$match.lastSender === "customer"), "the needs-reply filter is applied after grouping");
  const facet = pipeline.find((stage) => stage.$facet).$facet.items;
  assert.deepEqual(facet, [{ $skip: 20 }, { $limit: 20 }]);
  const [byName, byPhone] = pipeline[0].$match.$or;
  assert.equal(byName.customerName.test("0300-111 (x"), true, "search text is matched literally, not as a pattern");
  assert.equal(byPhone.customerPhone.source, "0300111", "a number is searched by its digits");
});

test("the route is registered for staff and the debug logging is gone", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "routes", "chatRoutes.js"), "utf8");
  assert.match(source, /router\.get\('\/conversations', auth, listConversations\)/);
  assert.doesNotMatch(source, /logger\.debug/);
});
