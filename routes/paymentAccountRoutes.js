const express = require('express');
const auth = require('../middleware/auth');
const requirePermission = require('../middleware/requirePermission');
const controller = require('../controllers/paymentAccountController');

const router = express.Router();

router.get('/', auth, requirePermission('payment_accounts.view'), controller.listPaymentAccounts);
router.get('/:id/reveal', auth, requirePermission('payment_accounts.view'), controller.revealPaymentAccount);
router.post('/preview', auth, requirePermission('payment_accounts.view'), controller.previewPaymentAccount);
router.post('/', auth, requirePermission('payment_accounts.edit'), controller.createPaymentAccount);
router.put('/:id', auth, requirePermission('payment_accounts.edit'), controller.updatePaymentAccount);
router.patch('/:id/active', auth, requirePermission('payment_accounts.edit'), controller.setPaymentAccountActive);

module.exports = router;
