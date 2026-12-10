const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();

const {
  getAllChats,
  getChatByCustomer,
  sendMessage,
  saveWhatsAppBotMessage
} = require('../controllers/chatController');

const auth = require('../middleware/auth');
const inboundController = require('../controllers/inboundController');
const { botAuth } = require('../middleware/botAuth');

// ======================
// 🔥 DEBUG: Check if functions are imported
// ======================
logger.debug('🔍 Chat Controller Functions:');
logger.debug('  - getAllChats:', typeof getAllChats);
logger.debug('  - getChatByCustomer:', typeof getChatByCustomer);
logger.debug('  - sendMessage:', typeof sendMessage);
logger.debug('  - saveWhatsAppBotMessage:', typeof saveWhatsAppBotMessage);

// ======================
// ✅ FIXED ORDER
// ======================

// 1. Bot route FIRST (requires the bot API key)
if (typeof saveWhatsAppBotMessage === 'function') {
  router.post('/whatsapp', botAuth, saveWhatsAppBotMessage);
  logger.debug('✅ Registered: POST /api/chats/whatsapp');
} else {
  logger.error('❌ saveWhatsAppBotMessage is not a function');
}

router.post('/whatsapp/claim', botAuth, inboundController.claim);

// 2. Protected routes with specific paths
if (typeof sendMessage === 'function') {
  router.post('/send', auth, sendMessage);
  logger.debug('✅ Registered: POST /api/chats/send');
} else {
  logger.error('❌ sendMessage is not a function');
}

if (typeof getChatByCustomer === 'function') {
  router.get('/customer/:phone', auth, getChatByCustomer);
  logger.debug('✅ Registered: GET /api/chats/customer/:phone');
} else {
  logger.error('❌ getChatByCustomer is not a function');
}

// 3. General routes LAST
if (typeof getAllChats === 'function') {
  router.get('/', auth, getAllChats);
  logger.debug('✅ Registered: GET /api/chats');
} else {
  logger.error('❌ getAllChats is not a function');
}

module.exports = router;
