const express = require('express');
const router = express.Router();
const { login, getCurrentAdmin, logout } = require('../controllers/authController');
const auth = require('../middleware/auth');
const loginRateLimiter = require('../middleware/loginRateLimiter');

// Public registration was removed. New accounts are created through POST /api/admins by an existing admin.
router.post('/login', loginRateLimiter, login);
router.get('/me', auth, getCurrentAdmin);
router.post('/logout', auth, logout);

module.exports = router;
