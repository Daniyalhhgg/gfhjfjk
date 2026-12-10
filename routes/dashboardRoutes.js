const express = require('express');
const router = express.Router();

const {
  getDashboardOverview,
  getActivityTimeline,
  getPopularPackages,
  getBookingTrends,
  getRecentActivity,
} = require('../controllers/dashboardController');
const { metrics } = require('../controllers/dashboardMetricsController');

const auth = require('../middleware/auth');


// ==============================
// 📊 DASHBOARD OVERVIEW
// ==============================
router.get('/overview', auth, getDashboardOverview);

// One set of numbers for the Dashboard, Customers and sidebar (step P6.1)
router.get('/metrics', auth, metrics);


// ==============================
// 📅 ACTIVITY TIMELINE (GRAPH DATA)
// ==============================
router.get('/timeline', auth, getActivityTimeline);


// ==============================
// 🍽️ POPULAR PACKAGES
// ==============================
router.get('/packages', auth, getPopularPackages);


// ==============================
// 📈 BOOKING + STATUS TRENDS
// ==============================
router.get('/trends', auth, getBookingTrends);


// ==============================
// 🔥 RECENT ACTIVITY FEED
// ==============================
router.get('/activity', auth, getRecentActivity);


module.exports = router;
