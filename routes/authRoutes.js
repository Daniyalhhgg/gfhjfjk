const express = require('express');
const router = express.Router();
const { login, getCurrentAdmin, logout, logoutEverywhere } = require('../controllers/authController');
const auth = require('../middleware/auth');
const loginRateLimiter = require('../middleware/loginRateLimiter');

// Public registration was removed. New accounts are created through POST /api/admins by an existing admin.
router.post('/login', loginRateLimiter, login);
router.get('/me', auth, getCurrentAdmin);
router.post('/logout', auth, logout);
router.post('/logout-all', auth, logoutEverywhere);

module.exports = router;
