const { listReports, runReport, toCsv } = require("../services/reports");

exports.list = (req, res) => res.json({ success: true, data: listReports() });

// GET /api/reports/:key?from&to&format=csv
exports.run = async (req, res, next) => {
  try {
    const result = await runReport(req.admin.restaurantId, req.params.key, req.query);
    if (req.query.format === "csv") {
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="${result.key}.csv"`);
      return res.send(`﻿${toCsv(result.columns, result.rows)}`);
    }
    return res.json({ success: true, data: result });
  } catch (error) { return next(error); }
};
