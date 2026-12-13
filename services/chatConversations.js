// The WhatsApp Chats inbox (step P8.6): one row per customer conversation, newest first, a page at a time.
// The full message list of one customer stays at GET /api/chats/customer/:phone.
const Chat = require("../models/Chat");

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 30;
const FILTERS = Object.freeze(["all", "needs_reply"]);

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const readQuery = (query = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(query.pageSize, 10) || DEFAULT_PAGE_SIZE));
  const search = String(query.search || "").trim().slice(0, 80);
  const filter = FILTERS.includes(query.filter) ? query.filter : "all";
  return { page, pageSize, search, filter };
};

// A conversation "needs a reply" when its newest message came from the customer (same rule as the sidebar badge).
async function listConversations(restaurantId, query = {}) {
  const { page, pageSize, search, filter } = readQuery(query);
  const match = { restaurantId };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    const digits = search.replace(/\D/g, "");
    match.$or = [{ customerName: pattern }, ...(digits.length >= 3 ? [{ customerPhone: new RegExp(escapeRegex(digits)) }] : [])];
  }
  const pipeline = [
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: "$customerPhone",
        customerName: { $first: "$customerName" },
        lastAt: { $first: "$createdAt" },
        lastSender: { $first: "$sender" },
        lastCustomerMessage: { $first: "$customerMessage" },
        lastBotReply: { $first: "$botReply" },
        lastMessageType: { $first: "$messageType" },
        messages: { $sum: 1 },
      },
    },
    ...(filter === "needs_reply" ? [{ $match: { lastSender: "customer" } }] : []),
    { $sort: { lastAt: -1 } },
    { $facet: { items: [{ $skip: (page - 1) * pageSize }, { $limit: pageSize }], total: [{ $count: "value" }] } },
  ];
  const [result] = await Chat.aggregate(pipeline);
  const items = (result?.items || []).map((row) => ({
    customerPhone: row._id,
    customerName: row.customerName || "",
    lastAt: row.lastAt,
    lastSender: row.lastSender || "",
    lastText: row.lastCustomerMessage || row.lastBotReply || "",
    lastMessageType: row.lastMessageType || "text",
    messages: row.messages,
    needsReply: row.lastSender === "customer",
  }));
  return { items, total: result?.total?.[0]?.value || 0, page, pageSize, filter, search };
}

module.exports = { listConversations, readQuery, FILTERS, MAX_PAGE_SIZE };
