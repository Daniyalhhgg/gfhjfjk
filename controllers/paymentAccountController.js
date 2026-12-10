const mongoose = require('mongoose');
const Admin = require('../models/Admin');
const PaymentAccount = require('../models/PaymentAccount');
const logger = require('../utils/logger');
const { recordAudit } = require('../services/auditLog');
const { publishDashboardNotification } = require('../services/dashboardNotificationService');
const { isValidIban, normalizeIban, maskNumber, publicAccount, buildInstructions } = require('../services/paymentAccountService');

const TYPES = ['bank', 'jazzcash', 'easypaisa', 'raast'];
const fail = (res, status, code, message) => res.status(status).json({ success: false, code, message });
const scope = (req) => ({ restaurantId: req.admin.restaurantId });
const text = (value) => (typeof value === 'string' ? value.trim() : '');

// Saving or deactivating an account needs the admin's own password again.
async function passwordIsCorrect(req) {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) return false;
  const admin = await Admin.findById(req.admin._id);
  return Boolean(admin) && admin.comparePassword(password);
}

function readFields(body) {
  const type = TYPES.includes(body.type) ? body.type : 'bank';
  const iban = normalizeIban(body.iban);
  const services = Array.isArray(body.services) ? [...new Set(body.services.map(text).filter(Boolean))] : [];
  return {
    type,
    bankName: text(body.bankName),
    accountTitle: text(body.accountTitle),
    accountNumber: text(body.accountNumber).replace(/\s+/g, ''),
    iban,
    instructions: text(body.instructions).slice(0, 500),
    services,
    isDefault: Boolean(body.isDefault),
    active: body.active === undefined ? true : Boolean(body.active),
  };
}

function validateFields(fields, body, { requireIbanConfirm }) {
  if (!fields.accountTitle) return 'An account title is required.';
  if (!fields.accountNumber && !fields.iban) return 'Enter an account number or an IBAN.';
  if (fields.iban && !isValidIban(fields.iban)) return 'The IBAN must start with PK and have 24 characters in total.';
  if (requireIbanConfirm && fields.iban && normalizeIban(body.ibanConfirm) !== fields.iban) {
    return 'Re-type the IBAN exactly to confirm it.';
  }
  return '';
}

const masked = (account) => (account ? publicAccount(account) : null);

async function announceChange(req, action, account) {
  const who = req.admin.name || req.admin.email;
  try {
    await publishDashboardNotification(req, {
      restaurantId: req.admin.restaurantId,
      sourceKey: `payment_account:${action}:${account._id}:${Date.now()}`,
      type: 'security_account_changed',
      title: 'Payment account changed',
      message: `${who} ${action} the ${account.bankName || account.type} account "${account.accountTitle}" (${maskNumber(account.accountNumber || account.iban)}).`,
      entityType: 'payment_account',
      entityId: String(account._id),
    });
  } catch (error) {
    logger.warn(`Payment account notification failed: ${error.message}`);
  }
}

exports.listPaymentAccounts = async (req, res) => {
  try {
    const accounts = await PaymentAccount.find(scope(req)).sort({ active: -1, isDefault: -1, createdAt: 1 }).lean();
    return res.json({ success: true, data: accounts.map((a) => publicAccount(a)) });
  } catch (error) {
    logger.error('List payment accounts error:', error.message);
    return fail(res, 500, 'PAYMENT_ACCOUNT_FAILED', 'Could not load the payment accounts');
  }
};

// The page shows numbers masked; "Show" calls this and the view is written to the audit log.
exports.revealPaymentAccount = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, 'VALIDATION_FAILED', 'Invalid account id');
    const account = await PaymentAccount.findOne({ _id: req.params.id, ...scope(req) }).lean();
    if (!account) return fail(res, 404, 'NOT_FOUND', 'Payment account not found');
    recordAudit({ req, action: 'payment_account.revealed', entity: 'payment_account', entityId: account._id });
    return res.json({ success: true, data: publicAccount(account, { reveal: true }) });
  } catch (error) {
    logger.error('Reveal payment account error:', error.message);
    return fail(res, 500, 'PAYMENT_ACCOUNT_FAILED', 'Could not load the account');
  }
};

async function saveAccount(req, res, existing) {
  const fields = readFields(req.body || {});
  const problem = validateFields(fields, req.body || {}, { requireIbanConfirm: !existing || fields.iban !== existing.iban });
  if (problem) return fail(res, 400, 'VALIDATION_FAILED', problem);
  if (!(await passwordIsCorrect(req))) return fail(res, 403, 'PASSWORD_REQUIRED', 'Enter your password to save payment details.');

  const before = existing ? masked(existing) : null;
  const target = existing || new PaymentAccount({ restaurantId: req.admin.restaurantId });
  Object.assign(target, fields, { changedAt: new Date(), changedBy: req.admin.name || req.admin.email || '' });
  await target.save();

  if (target.isDefault && target.active) {
    await PaymentAccount.updateMany({ ...scope(req), _id: { $ne: target._id } }, { $set: { isDefault: false } });
  }
  recordAudit({
    req,
    action: existing ? 'payment_account.updated' : 'payment_account.created',
    entity: 'payment_account',
    entityId: target._id,
    before,
    after: masked(target),
  });
  announceChange(req, existing ? 'updated' : 'added', target);
  return res.status(existing ? 200 : 201).json({ success: true, data: masked(target) });
}

exports.createPaymentAccount = async (req, res) => {
  try {
    return await saveAccount(req, res, null);
  } catch (error) {
    logger.error('Create payment account error:', error.message);
    return fail(res, 500, 'PAYMENT_ACCOUNT_FAILED', 'Could not save the account');
  }
};

exports.updatePaymentAccount = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, 'VALIDATION_FAILED', 'Invalid account id');
    const existing = await PaymentAccount.findOne({ _id: req.params.id, ...scope(req) });
    if (!existing) return fail(res, 404, 'NOT_FOUND', 'Payment account not found');
    return await saveAccount(req, res, existing);
  } catch (error) {
    logger.error('Update payment account error:', error.message);
    return fail(res, 500, 'PAYMENT_ACCOUNT_FAILED', 'Could not save the account');
  }
};

exports.setPaymentAccountActive = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, 'VALIDATION_FAILED', 'Invalid account id');
    const account = await PaymentAccount.findOne({ _id: req.params.id, ...scope(req) });
    if (!account) return fail(res, 404, 'NOT_FOUND', 'Payment account not found');
    if (!(await passwordIsCorrect(req))) return fail(res, 403, 'PASSWORD_REQUIRED', 'Enter your password to change payment details.');
    const before = masked(account);
    account.active = Boolean(req.body?.active);
    if (!account.active) account.isDefault = false;
    account.changedAt = new Date();
    account.changedBy = req.admin.name || req.admin.email || '';
    await account.save();
    recordAudit({ req, action: account.active ? 'payment_account.activated' : 'payment_account.deactivated', entity: 'payment_account', entityId: account._id, before, after: masked(account) });
    announceChange(req, account.active ? 'activated' : 'deactivated', account);
    return res.json({ success: true, data: masked(account) });
  } catch (error) {
    logger.error('Payment account active error:', error.message);
    return fail(res, 500, 'PAYMENT_ACCOUNT_FAILED', 'Could not update the account');
  }
};

// Shows how the customer message will look, without saving anything.
exports.previewPaymentAccount = (req, res) => {
  const fields = readFields(req.body || {});
  const percent = Number(req.body?.advancePercent);
  const amount = Number(req.body?.advanceAmount);
  const instructions = buildInstructions({
    account: { ...fields, source: 'preview' },
    booking: { advanceAmount: Number.isFinite(amount) ? amount : null },
    advancePercent: Number.isFinite(percent) ? percent : null,
  });
  return res.json({ success: true, data: { message: instructions.message } });
};
