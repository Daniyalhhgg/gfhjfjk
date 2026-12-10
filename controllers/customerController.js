


const Chat = require('../models/Chat');
const logger = require('../utils/logger');
const Booking = require('../models/Booking');

// ======================
// Get all customers
// ======================
exports.getAllCustomers = async (req, res) => {
  try {
    const restaurantId = req.admin.restaurantId;

    logger.debug(`\n👥 getAllCustomers:`);
    logger.debug(`   Restaurant: ${restaurantId}`);

    const customers = await Chat.aggregate([
      {
        $match: {
          restaurantId: restaurantId
        }
      },
      {
        $group: {
          _id: "$customerPhone",
          customerPhone: { $first: "$customerPhone" },
          customerName: { $first: "$customerName" },
          lastMessage: { $last: "$customerMessage" },
          lastBotReply: { $last: "$botReply" },
          lastMessageTime: { $max: "$createdAt" },
          messageCount: { $sum: 1 }
        }
      },
      { $sort: { lastMessageTime: -1 } }
    ]);

    logger.debug(`✅ Found ${customers.length} customers`);

    res.json({
      success: true,
      data: customers
    });

  } catch (error) {
    logger.error("❌ Get All Customers Error:", error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// ======================
// Get customer details (chats + bookings)
// ======================
exports.getCustomerDetails = async (req, res) => {
  try {
    const { phone } = req.params;
    const restaurantId = req.admin.restaurantId;

    logger.debug(`\n👥 getCustomerDetails:`);
    logger.debug(`   Phone: ${phone}`);
    logger.debug(`   Restaurant: ${restaurantId}`);

    const chats = await Chat.find({
      restaurantId: restaurantId,
      customerPhone: phone
    }).sort({ createdAt: -1 });

    const bookings = await Booking.find({
      restaurantId: restaurantId,
      customerPhone: phone
    }).sort({ createdAt: -1 });

    const customer = {
      customerPhone: phone,
      customerName: chats[0]?.customerName || "WhatsApp Customer",
      customerEmail: chats[0]?.customerEmail || ""
    };

    logger.debug(`✅ Found ${chats.length} chats and ${bookings.length} bookings`);

    res.json({
      success: true,
      customer,
      chats,
      bookings
    });

  } catch (error) {
    logger.error("❌ Get Customer Details Error:", error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// ======================
// Get customer by phone (Optional - fallback)
// ======================
exports.getCustomerByPhone = async (req, res) => {
  try {
    const { phone } = req.params;
    const restaurantId = req.admin.restaurantId;

    logger.debug(`\n👥 getCustomerByPhone:`);
    logger.debug(`   Phone: ${phone}`);
    logger.debug(`   Restaurant: ${restaurantId}`);

    const chats = await Chat.find({
      restaurantId: restaurantId,
      customerPhone: phone
    }).sort({ createdAt: -1 });

    logger.debug(`✅ Found ${chats.length} chats`);

    res.json({
      success: true,
      data: chats
    });

  } catch (error) {
    logger.error("❌ Get Customer By Phone Error:", error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};
