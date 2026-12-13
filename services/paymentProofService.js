const visionClient = require('../utils/visionClient');
const crypto = require('crypto');
const Setting = require('../models/Setting');
const Booking = require('../models/Booking');
const WeddingBooking = require('../models/WeddingBooking');
const PaymentAccount = require('../models/PaymentAccount');
const defaults = require('../config/paymentProofDefaults');
const logger = require('../utils/logger');
const { recordError } = require('./errorEvents');

// Reads a picture or PDF a customer sent and says whether it is a payment confirmation, what it shows, and whether it
// fits the booking (step P2.7). It only helps staff: nothing here ever verifies a payment.

const DAY_MS = 24 * 60 * 60 * 1000;

const getProofSettings = async (restaurantId) => {
  let saved = null;
  try {
    const row = await Setting.findOne({ restaurantId }).select('paymentProof').lean();
    saved = row && row.paymentProof;
  } catch (error) {
    logger.warn(`Payment proof settings could not be read: ${error.message}`);
  }
  const pick = (key) => (saved && saved[key] !== undefined && saved[key] !== null && saved[key] !== '' ? saved[key] : defaults[key]);
  return {
    aiEnabled: pick('aiEnabled') === true,
    model: String(pick('model') || '').trim(),
    amountTolerance: Number(pick('amountTolerance')),
    minConfidence: Number(pick('minConfidence')),
    maxImageMb: Number(pick('maxImageMb')),
    dateGraceDays: Number(pick('dateGraceDays')),
  };
};

const PROMPT = [
  'You look at one picture or PDF that a hotel customer sent on WhatsApp.',
  'Decide if it is a payment confirmation: a bank app or wallet screen (JazzCash, Easypaisa, Raast, any bank), a transfer receipt, or a deposit slip.',
  'Answer with JSON only, no other text, in exactly this shape:',
  '{"kind":"payment|id_document|place_photo|menu_or_text|other","isPayment":true|false,"confidence":0..1,',
  '"amount":number|null,"currency":"PKR"|null,"date":"YYYY-MM-DD"|null,"time":"HH:MM"|null,"transactionId":string|null,',
  '"senderName":string|null,"receiverName":string|null,"receiverAccountLast4":string|null,"bank":string|null,"summary":"one short English line"}',
  'Use null for anything you cannot read. Never guess an amount or an account number.',
].join(' ');

const asNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(String(value).replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};
const asText = (value, max = 80) => (value === null || value === undefined ? '' : String(value).trim().slice(0, max));
const digitsTail = (value, count = 4) => String(value || '').replace(/\D/g, '').slice(-count);

// Turns the model's answer into one fixed shape, even when it wraps the JSON in text.
const parseExtraction = (raw) => {
  const text = String(raw || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data;
  try { data = JSON.parse(text.slice(start, end + 1)); } catch (error) { return null; }
  if (!data || typeof data !== 'object') return null;
  const confidence = Number(data.confidence);
  return {
    kind: asText(data.kind, 30) || 'other',
    isPayment: data.isPayment === true,
    confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0,
    amount: asNumber(data.amount),
    currency: asText(data.currency, 5),
    date: /^\d{4}-\d{2}-\d{2}$/.test(asText(data.date, 10)) ? asText(data.date, 10) : '',
    time: asText(data.time, 8),
    transactionId: asText(data.transactionId, 60),
    senderName: asText(data.senderName, 80),
    receiverName: asText(data.receiverName, 80),
    receiverAccountLast4: digitsTail(data.receiverAccountLast4),
    bank: asText(data.bank, 60),
    summary: asText(data.summary, 160),
  };
};

// The call to the vision model lives in utils/visionClient.js so tests can replace it.
const defaultCall = (input) => visionClient.describeImage({ ...input, prompt: PROMPT });

// Returns the reading, or null when the AI is off, not configured, or fails. The caller then uses the older rule.
const readProof = async ({ buffer, mime, settings, restaurantId, call = defaultCall, apiKey = process.env.ANTHROPIC_API_KEY }) => {
  if (!settings.aiEnabled) return null;
  if (!settings.model || !apiKey) {
    recordError({ code: 'PAYMENT_PROOF_AI_NOT_CONFIGURED', restaurantId, detail: 'Payment proof AI is on but the model or API key is missing.' });
    return null;
  }
  if (buffer.length > settings.maxImageMb * 1024 * 1024) return null;
  try {
    return parseExtraction(await call({ buffer, mime, model: settings.model, apiKey }));
  } catch (error) {
    logger.warn(`Payment proof reading failed: ${error.message}`);
    recordError({ code: 'PAYMENT_PROOF_AI_FAILED', restaurantId, detail: error.message });
    return null;
  }
};

const imageHash = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

// attach: payment proof. not_payment: leave bookings alone. unsure: the caller decides with the older rule and flags it.
const decide = (extraction, settings) => {
  if (!extraction) return 'unsure';
  if (extraction.confidence < settings.minConfidence) return 'unsure';
  return extraction.isPayment ? 'attach' : 'not_payment';
};

const dueOf = (booking) => Number(booking.advanceAmount || (booking.quotation && booking.quotation.advanceRequired) || 0);

// With several open bookings the amount decides which one the screenshot is for.
const pickBooking = (candidates, extraction, tolerance) => {
  if (!candidates.length) return { booking: null, ambiguous: false };
  if (candidates.length === 1) return { booking: candidates[0], ambiguous: false };
  if (extraction && extraction.amount !== null) {
    const fitting = candidates.filter((item) => Math.abs(dueOf(item) - extraction.amount) <= tolerance);
    if (fitting.length === 1) return { booking: fitting[0], ambiguous: false };
  }
  return { booking: candidates[0], ambiguous: true };
};

const normalizeName = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((word) => word.length > 2);

const accountMatches = (extraction, accounts) => {
  if (!accounts.length) return 'unknown';
  if (!extraction.receiverAccountLast4 && !extraction.receiverName) return 'unknown';
  const hit = accounts.some((account) => {
    const lastDigits = [digitsTail(account.accountNumber), digitsTail(account.iban)].filter(Boolean);
    if (extraction.receiverAccountLast4 && lastDigits.includes(extraction.receiverAccountLast4)) return true;
    const wanted = normalizeName(account.accountTitle);
    const seen = normalizeName(extraction.receiverName);
    return wanted.length > 0 && seen.length > 0 && wanted.filter((word) => seen.includes(word)).length >= Math.min(2, wanted.length);
  });
  return hit ? 'match' : 'mismatch';
};

// Compares the reading with one booking. Every answer is "match", "mismatch" or "unknown"; nothing is decided here.
const runChecks = ({ extraction, booking, accounts, settings, now = Date.now() }) => {
  const due = dueOf(booking);
  const amount = extraction.amount === null ? 'unknown'
    : Math.abs(extraction.amount - due) <= settings.amountTolerance ? 'match' : 'mismatch';
  let date = 'unknown';
  if (extraction.date) {
    const paidAt = new Date(`${extraction.date}T12:00:00Z`).getTime();
    const created = new Date(booking.createdAt || now).getTime();
    date = paidAt >= created - (settings.dateGraceDays + 1) * DAY_MS && paidAt <= now + 2 * DAY_MS ? 'match' : 'mismatch';
  }
  return { amount, account: accountMatches(extraction, accounts), date, due };
};

// The same receipt reused: same picture bytes or same bank transaction id on another booking.
const findDuplicate = async ({ restaurantId, hash, transactionId, excludeId }) => {
  const or = [{ 'paymentProofCheck.imageHash': hash }];
  if (transactionId) or.push({ 'paymentProofCheck.transactionId': transactionId });
  const filter = { restaurantId, $or: or };
  if (excludeId) filter._id = { $ne: excludeId };
  const [standard, event] = await Promise.all([
    Booking.findOne(filter).select('_id').lean(),
    WeddingBooking.findOne(filter).select('_id').lean(),
  ]);
  return Boolean(standard || event);
};

const loadAccounts = (restaurantId) => PaymentAccount.find({ restaurantId, active: true }).lean();

// What is stored on the booking, and shown beside the screenshot on the review page.
const buildRecord = ({ extraction, checks, duplicate, hash, decision, ambiguous }) => ({
  decision,
  readAt: new Date(),
  needsReview: decision !== 'attach' || ambiguous || duplicate || checks.amount === 'mismatch' || checks.account === 'mismatch',
  ambiguousBooking: Boolean(ambiguous),
  duplicate: Boolean(duplicate),
  imageHash: hash,
  amount: extraction ? extraction.amount : null,
  date: extraction ? extraction.date : '',
  time: extraction ? extraction.time : '',
  transactionId: extraction ? extraction.transactionId : '',
  senderName: extraction ? extraction.senderName : '',
  receiverName: extraction ? extraction.receiverName : '',
  receiverAccountLast4: extraction ? extraction.receiverAccountLast4 : '',
  bank: extraction ? extraction.bank : '',
  confidence: extraction ? extraction.confidence : 0,
  checks: checks ? { amount: checks.amount, account: checks.account, date: checks.date, due: checks.due } : null,
});

const MARK = { match: 'OK', mismatch: 'DOES NOT MATCH', unknown: 'not readable' };

// Extra lines for the staff alert (A4); they never replace the old lines.
const alertLines = (record) => {
  if (!record || !record.checks) return [];
  const lines = ['', '*Screenshot check (AI reading, please verify yourself)*'];
  if (record.amount !== null) lines.push(`Amount on screenshot: Rs ${Number(record.amount).toLocaleString('en-PK')} - ${MARK[record.checks.amount]}`);
  else lines.push(`Amount on screenshot: ${MARK.unknown}`);
  lines.push(`Receiving account: ${MARK[record.checks.account]}`);
  lines.push(`Payment date${record.date ? ` (${record.date})` : ''}: ${MARK[record.checks.date]}`);
  if (record.transactionId) lines.push(`Transaction id: ${record.transactionId}`);
  if (record.duplicate) lines.push('WARNING: this receipt was already used on another booking.');
  if (record.ambiguousBooking) lines.push('NOTE: the customer has several open bookings; please confirm which one this is for.');
  return lines;
};

module.exports = {
  getProofSettings, parseExtraction, readProof, imageHash, decide, pickBooking, runChecks,
  findDuplicate, loadAccounts, buildRecord, alertLines, dueOf,
};
