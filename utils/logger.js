const util = require('util');
const pino = require('pino');

// Structured logger (step P1.7). Production prints "info" and above; development prints everything.
// Routine request and flow details are logged at "debug", so customer message text never reaches production logs.
// LOG_LEVEL overrides the default. The methods accept console-style arguments.

const defaultLevel = () => (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

const base = pino({
  level: String(process.env.LOG_LEVEL || '').trim() || defaultLevel(),
  redact: { paths: ['password', '*.password', 'token', '*.token', 'authorization', '*.authorization'], censor: '[hidden]' },
});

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

const logger = {
  error: write('error'),
  warn: write('warn'),
  info: write('info'),
  debug: write('debug'),
  child: (bindings) => base.child(bindings),
  get level() { return base.level; },
  set level(value) { base.level = value; },
};

module.exports = logger;
