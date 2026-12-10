const { getReasons, saveReasons } = require("../services/cancellationReasons");

exports.list = async (req, res, next) => {
  try { res.json({ success: true, data: await getReasons(req.admin.restaurantId) }); } catch (error) { next(error); }
};

exports.save = async (req, res, next) => {
  try { res.json({ success: true, data: await saveReasons(req.admin.restaurantId, req.body && req.body.reasons) }); } catch (error) { next(error); }
};
