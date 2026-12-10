const { getMetrics } = require("../services/dashboardMetrics");

// GET /api/dashboard/metrics?period&from&to&dateBasis&services&status&source&compare
exports.metrics = async (req, res, next) => {
  try {
    const data = await getMetrics(req.admin.restaurantId, req.query);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
