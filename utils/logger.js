const util = require('util');
const pino = require('pino');

// Structured logger (step P1.7). Production prints "info" and above; development prints everything.
// Routine request and flow details are logged at "debug", so customer message text never reaches production logs.
// LOG_LEVEL overrides the default. The methods accept console-style arguments.

const defaultLevel = () => (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

// Phone numbers never reach the log in full (step P10.6): only the last four digits stay. A run of 10 to 15 digits
// (spaces, dashes and a leading + allowed) counts as a phone number.
const PHONE_IN_TEXT = /\+?\d(?:[\s-]?\d){9,14}/g;
const maskDigits = (text) => {
  const digits = String(text).replace(/\D/g, '');
  return digits.length <= 4 ? '****' : `***${digits.slice(-4)}`;
};
const maskPhones = (text) => String(text).replace(PHONE_IN_TEXT, maskDigits);
const PHONE_KEYS = ['phone', 'customerPhone', 'fromNumber', 'csNumber'];
const SECRET_KEYS = ['password', 'token', 'authorization'];

const options = () => ({
  level: String(process.env.LOG_LEVEL || '').trim() || defaultLevel(),
  redact: {
    paths: [...SECRET_KEYS, ...PHONE_KEYS].flatMap((key) => [key, `*.${key}`]),
    censor: (value, path) => (SECRET_KEYS.includes(path[path.length - 1]) ? '[hidden]' : maskDigits(value)),
  },
  hooks: {
    // The message text of every line, whatever level, has its phone numbers masked.
    logMethod(args, method) {
      method.apply(this, args.map((arg) => (typeof arg === 'string' ? maskPhones(arg) : arg)));
    },
  },
});

const wrap = (base) => {
  const write = (level) => (...args) => {
    if (args.length === 1 && args[0] && typeof args[0] === 'object' && !(args[0] instanceof Error)) {
      base[level](args[0]);
      return;
    }
    if (args.length === 2 && typeof args[0] === 'string' && args[1] && typeof args[1] === 'object' && !(args[1] instanceof Error)) {
      base[level](args[1], args[0]);
      return;
    }
    base[level](util.format(...args));
  };
  return {
    error: write('error'),
    warn: write('warn'),
    info: write('info'),
    debug: write('debug'),
    child: (bindings) => base.child(bindings),
    get level() { return base.level; },
    set level(value) { base.level = value; },
  };
};

// The same logger writing to another stream; used by tests to read what would be logged.
const createLogger = (stream) => wrap(stream ? pino(options(), stream) : pino(options()));

const logger = createLogger();

module.exports = logger;
module.exports.maskPhones = maskPhones;
module.exports.createLogger = createLogger;
