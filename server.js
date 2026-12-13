
const path = require('path');
const dotenvPath = path.join(__dirname, '.env');
const dotenvResult = require('dotenv').config({ path: dotenvPath });
if (dotenvResult.error) {
  console.log(`[env] dotenv did not load ${dotenvPath} (${dotenvResult.error.message}). Using process environment only.`);
} else {
  console.log(`[env] dotenv loaded from ${dotenvPath}`);
}

// The WhatsApp token has two common names in .env. Accept either one everywhere in the backend.
if (!process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_TOKEN) process.env.WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_TOKEN;
if (!process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_ACCESS_TOKEN) process.env.WHATSAPP_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;

const logger = require('./utils/logger'); // after dotenv, so LOG_LEVEL and NODE_ENV from .env apply

// Stop with a readable message when a required setting is missing (skipped in tests).
if (process.env.NODE_ENV !== 'test') require('./config/env').assertEnv();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const http = require('http');

const app = express();
const server = http.createServer(app);

// ======================
// SOCKET.IO SETUP
// ======================
const { initSocket } = require('./realtime/socket');
const io = initSocket(server);
app.set('io', io);

// ======================
// MIDDLEWARE
// ======================
app.use(helmet());

// ======================
// CORS CONFIG (PRODUCTION READY)
// ======================
const { isAllowedOrigin } = require('./config/allowedOrigins');

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    } else {
      return callback(new Error('CORS not allowed'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'] 
}));

// Proper preflight handling
app.options(/.*/, cors());

// ======================
// BODY PARSER
// ======================
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(require('./middleware/activityContext'));
app.use(require('./middleware/csrfOrigin'));
app.use(require('./middleware/safeErrors').maskServerErrors);

// ======================
// LOGGER
// ======================
app.use((req, res, next) => {
  logger.debug(`📡 ${req.method} ${req.originalUrl}`);
  next();
});

// ======================
// DATABASE
// ======================
mongoose.connect(process.env.MONGODB_URI)
  .then(async () => {
    logger.info('✅ MongoDB Connected');
    await require('./services/hotelConfig').primeHotelConfig();
    try {
      await require('./services/reminderQueue').restorePendingReminders();
    } catch (err) {
      logger.error('❌ Pending reminder recovery failed:', err.message);
    }
    try {
      require('./services/broadcastScheduleService').startBroadcastScheduleWorker();
      require('./services/broadcastWorker').startBroadcastWorker();
    } catch (err) {
      logger.error('❌ Broadcast scheduler startup failed:', err.message);
    }
    try {
      require('./services/supportAutomationService').startSupportAutomation(io);
    } catch (err) {
      logger.error('❌ Support automation startup failed:', err.message);
    }
    try {
      const seeds = require('./seeds');
      if (seeds.seedOnStart()) await seeds.runSeeds();
      await require('./services/categoryService').loadCategories();
    } catch (err) {
      logger.error('❌ Menu seed failed:', err.message);
      process.exit(1);
    }
  })
  .catch(err => {
    logger.error('❌ Mongo Error:', err.message);
    process.exit(1);
  });

// ======================
// ROOT ROUTE
// ======================
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'API RUNNING'
  });
});

// ======================
// TEST ROUTE
// ======================
app.get('/api/test', (req, res) => {
  logger.debug("🔥 TEST ROUTE HIT");
  res.json({ success: true });
});

// ======================
// MAIN ROUTES
// ======================
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/admins', require('./routes/adminRoutes'));
app.use('/api/chats', require('./routes/chatRoutes'));
app.use('/api/bookings', require('./routes/bookingRoutes'));
app.use('/api/customers', require('./routes/customerRoutes'));
app.use('/api/customers', require('./routes/customerProfileRoutes'));
app.use('/api/dashboard', require('./routes/dashboardRoutes'));
app.use('/api/dashboard/notifications', require('./routes/dashboardNotificationRoutes'));
app.use('/api/webhook', require('./routes/webhookRoutes'));
app.use('/api/whatsapp', require('./routes/whatsappDeliveryRoutes'));
app.use('/api/nav', require('./routes/navRoutes'));
app.use('/api/reminders', require('./routes/reminderRoutes'));
app.use('/api/agent', require('./routes/agentReply'));
app.use('/api/slots', require('./routes/slotRoutes'));
app.use('/api/rooms', require('./routes/roomRoutes'));
app.use('/api/menus', require('./routes/menuRoutes'));
app.use('/api/inquiry-learning', require('./routes/inquiryLearningRoutes'));
app.use('/api/loyalty', require('./routes/loyaltyRoutes'));
app.use('/api/settings/cancellation-reasons', require('./routes/cancellationReasonRoutes'));
app.use('/api/settings', require('./routes/settingRoutes'));
app.use('/api/weddings', require('./routes/weddingRoutes'));
app.use('/api/corporate', require('./routes/corporateRoutes'));
app.use('/api/agent-requests', require('./routes/agentRequestRoutes'));
app.use('/api/errors', require('./routes/errorLogRoutes'));
app.use('/api/activity', require('./routes/activityRoutes'));
app.use('/api/reports', require('./routes/reportRoutes'));
app.use('/api/whatsapp-templates', require('./routes/whatsappTemplateRoutes'));
app.use('/api/payment-accounts', require('./routes/paymentAccountRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));
app.use('/api/system', require('./routes/systemRoutes'));
app.use('/api/exports', require('./routes/exportRoutes'));
app.use('/api/notification-settings', require('./routes/notificationSettingsRoutes'));
app.use('/api', require('./routes/botTextRoutes'));


// ======================
// HUMAN MODE ROUTES (FINAL FIXED)
// ======================

try {
  const humanModeRoutes = require('./routes/Humanmoderoutes');

  // Clean mounting - no extra wrapper
  app.use('/api/human-mode', humanModeRoutes);

  logger.info("🚀 HUMAN MODE ROUTES REGISTERED SUCCESSFULLY");


} catch (err) {
  logger.error("❌ humanModeRoutes error:", err.message);
}

// ======================
// HEALTH CHECK
// ======================
// The version lets the release checklist confirm which backend runs (step P10.8).
const { version: APP_VERSION } = require('./package.json');
app.get('/health', (req, res) => {
  res.json({ status: 'OK', version: APP_VERSION });
});

// ======================
// 404 HANDLER
// ======================
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.originalUrl}`
  });
});

// ======================
// ERROR HANDLER (must be last)
// ======================
app.use(require('./middleware/safeErrors').errorHandler);

// ======================
// START SERVER
// ======================
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
});
