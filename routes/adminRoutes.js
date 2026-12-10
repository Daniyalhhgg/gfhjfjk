const express = require('express');
const auth = require('../middleware/auth');
const requirePermission = require('../middleware/requirePermission');
const { createAdmin, listAdmins, updateAdmin, resetAdminPassword } = require('../controllers/adminController');

const router = express.Router();

router.get('/', auth, requirePermission('staff.manage'), listAdmins);
router.post('/', auth, requirePermission('staff.manage'), createAdmin);
router.patch('/:id', auth, requirePermission('staff.manage'), updateAdmin);
router.post('/:id/password', auth, requirePermission('staff.manage'), resetAdminPassword);

module.exports = router;
