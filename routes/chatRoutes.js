const express = require('express');
const router = express.Router();

const { getAllChats, getChatByCustomer, sendMessage, saveWhatsAppBotMessage, listConversations } = require('../controllers/chatController');
const auth = require('../middleware/auth');
const inboundController = require('../controllers/inboundController');
const { botAuth } = require('../middleware/botAuth');

// Bot routes (the bot API key is required).
router.post('/whatsapp', botAuth, saveWhatsAppBotMessage);
router.post('/whatsapp/claim', botAuth, inboundController.claim);

// Staff routes with a fixed path first, the general list last.
router.post('/send', auth, sendMessage);
router.get('/conversations', auth, listConversations);
router.get('/customer/:phone', auth, getChatByCustomer);
router.get('/', auth, getAllChats);

module.exports = router;
