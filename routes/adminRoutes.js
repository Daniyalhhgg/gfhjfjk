const express = require('express');
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { createAdmin } = require('../controllers/adminController');

const router = express.Router();

router.post('/', auth, requireRole('admin'), createAdmin);

module.exports = router;
