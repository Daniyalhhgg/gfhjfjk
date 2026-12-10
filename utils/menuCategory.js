const { resolveCategorySync } = require("../services/categoryService");

// Finds which service a package name or free text belongs to, using the services saved in the CRM (names and aliases).
module.exports = (packageName) => resolveCategorySync(packageName);
