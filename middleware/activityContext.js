const { runWithContext } = require("../services/activityContext");

// Opens the actor context for one request (step P5.1). Mounted once, before the routes.
module.exports = (req, res, next) => runWithContext(() => next());
