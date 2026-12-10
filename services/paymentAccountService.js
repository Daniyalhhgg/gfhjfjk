const PaymentAccount = require('../models/PaymentAccount');
const logger = require('../utils/logger');
const { formatMoney } = require('./hotelConfig');
const { recordError } = require('./errorEvents');

// ---- values from the old .env settings (shadow fallback until the Payment Accounts page is filled in) ----
const cleanEnvValue = (value) => String(value ?? '')
  .replace(/^﻿/, '')
  .trim()
  .replace(/^['"]+|['"]+$/g, '')
  .trim();

const readEnv = (name) => {
  if (Object.prototype.hasOwnProperty.call(process.env, name)) return cleanEnvValue(process.env[name]);
  const match = Object.keys(process.env).find((key) => key.trim() === name);
  return match ? cleanEnvValue(process.env[match]) : '';
};

// Whole-value placeholders only (for example "CONFIGURE ACCOUNT TITLE", "set_me").
const isPlaceholderValue = (value) => {
  const v = cleanEnvValue(value);
  if (!v) return true;
  return /^(?:<(?:configure|placeholder|set_[a-z0-9_]+|[^>]+)>|(?:please\s+)?(?:configure|placeholder|changeme|todo|xxx+)(?:[\s_-]+[a-z0-9]+)*|set_[a-z0-9_]+)$/i.test(v);
};

const usable = (value) => {
  const v = cleanEnvValue(value);
  return v && !isPlaceholderValue(v) ? v : '';
};

const envAccount = () => {
  const accountTitle = usable(readEnv('PAYMENT_ACCOUNT_TITLE'));
  const accountNumber = usable(readEnv('PAYMENT_ACCOUNT_NUMBER'));
  const iban = usable(readEnv('PAYMENT_IBAN'));
  if (!accountTitle || !(accountNumber || iban)) return null;
  return { source: 'env', type: 'bank', bankName: readEnv('PAYMENT_BANK_NAME'), accountTitle, accountNumber, iban, instructions: '' };
};

// ---- validation helpers used by the Payment Accounts page ----
// Pakistani IBAN: PK, two check digits, then 20 letters or digits (24 characters in all).
const IBAN_PATTERN = /^PK\d{2}[A-Z0-9]{20}$/;
const normalizeIban = (value) => String(value || '').replace(/\s+/g, '').toUpperCase();
const isValidIban = (value) => IBAN_PATTERN.test(normalizeIban(value));

const maskNumber = (value) => {
  const text = String(value || '');
  if (text.length <= 4) return text ? '••••' : '';
  return `${'•'.repeat(Math.min(text.length - 4, 8))}${text.slice(-4)}`;
};

const publicAccount = (account, { reveal = false } = {}) => ({
  id: String(account._id),
  type: account.type,
  bankName: account.bankName,
  accountTitle: account.accountTitle,
  accountNumber: reveal ? account.accountNumber : maskNumber(account.accountNumber),
  iban: reveal ? account.iban : maskNumber(account.iban),
  instructions: account.instructions,
  services: account.services || [],
  isDefault: Boolean(account.isDefault),
  active: Boolean(account.active),
  changedAt: account.changedAt || account.updatedAt || null,
  changedBy: account.changedBy || '',
});

// ---- choosing the account for a service ----
const appliesToService = (account, service) => {
  const list = Array.isArray(account.services) ? account.services : [];
  return list.length === 0 || (service && list.includes(service));
};

async function pickAccount(restaurantId, service) {
  const accounts = await PaymentAccount.find({ restaurantId, active: true }).sort({ isDefault: -1, createdAt: 1 }).lean();
  // An account that names the service wins over one that applies to every service.
  const specific = accounts.find((a) => a.services?.length && appliesToService(a, service));
  return specific || accounts.find((a) => appliesToService(a, service)) || null;
}

// Returns the account the customer should pay: the database first, then the old .env values, else null.
async function resolvePaymentAccount(restaurantId, { service } = {}) {
  try {
    const account = await pickAccount(restaurantId, service);
    if (account) {
      return {
        source: 'database',
        accountId: String(account._id),
        type: account.type,
        bankName: account.bankName,
        accountTitle: account.accountTitle,
        accountNumber: account.accountNumber,
        iban: account.iban,
        instructions: account.instructions,
      };
    }
  } catch (error) {
    logger.error('Payment account lookup failed:', error.message);
  }
  return envAccount();
}

const LINES = {
  bank: 'Bank',
  title: 'Account title',
  number: 'Account number',
  iban: 'IBAN',
  advance: 'Advance',
};

function paymentLines(account, advanceAmount, advancePercent) {
  return [
    account.bankName ? `${LINES.bank}: ${account.bankName}` : '',
    account.accountTitle ? `${LINES.title}: ${account.accountTitle}` : '',
    account.accountNumber ? `${LINES.number}: ${account.accountNumber}` : '',
    account.iban ? `${LINES.iban}: ${account.iban}` : '',
    advanceAmount != null ? `${LINES.advance} (${advancePercent}%): ${formatMoney(advanceAmount)}` : '',
    account.instructions || '',
  ].filter(Boolean);
}

const numeric = (value) => (value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);

// The object the bot and the CRM read. `required: false` means no advance is due.
function buildInstructions({ account, booking, advancePercent }) {
  const advanceAmount = numeric(booking?.advanceAmount);
  const percent = numeric(advancePercent) ?? numeric(booking?.advancePercent);
  if (percent === 0) {
    return {
      configured: true,
      required: false,
      bankName: '',
      accountTitle: '',
      accountNumber: '',
      iban: '',
      advanceAmount: 0,
      advancePercent: 0,
      message: 'No advance payment is required. The booking remains pending until staff confirms it.',
    };
  }
  if (!account) {
    return {
      configured: false,
      required: true,
      bankName: '',
      accountTitle: '',
      accountNumber: '',
      iban: '',
      advanceAmount,
      advancePercent: percent,
      message: 'Payment account is not configured.',
    };
  }
  const lines = paymentLines(account, advanceAmount, percent);
  return {
    configured: true,
    required: true,
    source: account.source,
    accountId: account.accountId || '',
    type: account.type,
    bankName: account.bankName || '',
    accountTitle: account.accountTitle || '',
    accountNumber: account.accountNumber || '',
    iban: account.iban || '',
    advanceAmount,
    advancePercent: percent,
    message: `Please pay the ${percent}% advance using these company account details:\n${lines.join('\n')}\nAfter payment, send the screenshot on this WhatsApp chat.`,
  };
}

// One call for standard, wedding and corporate bookings.
async function paymentInstructionsFor(restaurantId, booking, { service, advancePercent } = {}) {
  const percent = numeric(advancePercent) ?? numeric(booking?.advancePercent);
  if (percent === 0) return buildInstructions({ account: null, booking, advancePercent: 0 });
  const account = await resolvePaymentAccount(restaurantId, { service });
  if (!account) {
    recordError({
      code: 'PAYMENT_ACCOUNT_MISSING',
      restaurantId,
      bookingId: booking?._id ? String(booking._id) : '',
      detail: 'No active payment account is set up, so the customer could not be given payment details.',
    });
  } else if (account.source === 'env') {
    logger.warn('Payment details came from the .env settings. Add the account on the Payment Accounts page.');
  }
  return buildInstructions({ account, booking, advancePercent });
}

// What is stored on the booking: the account that was shown to the customer at that moment.
const accountSnapshot = (account) => (account ? {
  source: account.source,
  accountId: account.accountId || '',
  type: account.type,
  bankName: account.bankName || '',
  accountTitle: account.accountTitle || '',
  accountNumberLast4: String(account.accountNumber || '').slice(-4),
  ibanLast4: String(account.iban || '').slice(-4),
  sentAt: new Date(),
} : null);

module.exports = {
  readEnv,
  isPlaceholderValue,
  isValidIban,
  normalizeIban,
  maskNumber,
  publicAccount,
  resolvePaymentAccount,
  buildInstructions,
  paymentInstructionsFor,
  accountSnapshot,
};
