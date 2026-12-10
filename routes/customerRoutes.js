const express = require('express');
const logger = require('../utils/logger');
const router = express.Router();

const {
  getAllCustomers,
  getCustomerDetails,
  getCustomerByPhone
} = require('../controllers/customerController');

const { broadcastMessage, getBroadcastAudiences } = require('../controllers/broadcastController');
const {
  listBroadcastSchedules,
  createBroadcastSchedule,
  updateBroadcastSchedule,
  runBroadcastScheduleNow,
  deleteBroadcastSchedule,
} = require('../controllers/broadcastScheduleController');

const auth = require('../middleware/auth');

logger.debug('🔍 Customer Controller Functions:');
logger.debug('  - getAllCustomers:', typeof getAllCustomers);
logger.debug('  - getCustomerDetails:', typeof getCustomerDetails);
logger.debug('  - getCustomerByPhone:', typeof getCustomerByPhone);
logger.debug('  - broadcastMessage:', typeof broadcastMessage);

// Specific routes FIRST
if (typeof getCustomerDetails === 'function') {
  router.get('/:phone/details', auth, getCustomerDetails);
  logger.debug('✅ Registered: GET /api/customers/:phone/details');
} else {
  logger.error('❌ getCustomerDetails is not a function');
}

// Broadcast route
if (typeof broadcastMessage === 'function') {
  router.get('/broadcast/audiences', auth, getBroadcastAudiences);
  router.post('/broadcast', auth, broadcastMessage);
  router.get('/broadcast/jobs', auth, listBroadcastSchedules);
  router.post('/broadcast/jobs', auth, createBroadcastSchedule);
  router.patch('/broadcast/jobs/:id', auth, updateBroadcastSchedule);
  router.post('/broadcast/jobs/:id/run-now', auth, runBroadcastScheduleNow);
  router.delete('/broadcast/jobs/:id', auth, deleteBroadcastSchedule);
  logger.debug('✅ Registered: POST /api/customers/broadcast');
} else {
  logger.error('❌ broadcastMessage is not a function');
}

// General routes LAST
if (typeof getAllCustomers === 'function') {
  router.get('/', auth, getAllCustomers);
  logger.debug('✅ Registered: GET /api/customers');
} else {
  logger.error('❌ getAllCustomers is not a function');
}

module.exports = router;
