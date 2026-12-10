#!/usr/bin/env node
// Hardcoded-value guard (step P1.8). Run with: npm run check:hardcoded
//
// Business values (hotel names, service names, currency, timezone, languages, colours, hosts) must come from settings,
// not from code. This scans the backend source for literals that should not be there.
//
// Existing violations are recorded per file and rule in scripts/hardcoded-baseline.json. The guard fails when a file has
// MORE violations of a rule than the baseline allows, so the list can only shrink. Later steps lower the numbers; a run
// that finds fewer violations than the baseline asks you to refresh it with: npm run check:hardcoded -- --update-baseline
//
// Allow-listed: seeds, tests, scripts, and the single files that own a value (tenant, hotelDefaults, whatsappClient).

const fs = require('fs');
const path = require('path');
const { isKnownCode } = require('../errors/catalog');

const ROOT = path.join(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'hardcoded-baseline.json');
const SCAN_DIRS = ['controllers', 'services', 'middleware', 'utils', 'routes', 'realtime', 'models', 'config', 'errors'];
const SCAN_FILES = ['server.js'];

const ALLOW_PREFIXES = ['seeds/', 'test/', 'scripts/'];
const ALLOWED_FILES = {
  'restaurant-1': ['config/tenant.js'],
  'asia-karachi': ['config/hotelDefaults.js'],
  'graph-host': ['services/whatsappClient.js'],
  'urdu-script': ['config/defaultAgentPrompt.json'],
};

const ROMAN_URDU_WORDS = ['aapki', 'aapka', 'apka', 'shukriya', 'kya', 'nahi', 'karein', 'kijiye', 'janab', 'mehrbani', 'shukria', 'bhai', 'zaroor', 'dobara'];
const SERVICE_NAMES = ['Hi-Tea Buffet', 'Hi Tea Buffet', 'Dinner Buffet', "D'Fusion", 'Wedding Package', 'Pool/Gym'];

const RULES = [
  { id: 'urdu-script', test: (line) => /[؀-ۿ]/.test(line) },
  { id: 'roman-urdu', test: (line) => new RegExp(`\\b(${ROMAN_URDU_WORDS.join('|')})\\b`, 'i').test(stripCode(line)) },
  { id: 'service-name', test: (line) => SERVICE_NAMES.some((name) => line.includes(name)) },
  { id: 'restaurant-1', test: (line) => /restaurant-1/.test(line) },
  { id: 'asia-karachi', test: (line) => /Asia\/Karachi/.test(line) },
  { id: 'graph-host', test: (line) => /graph\.facebook\.com/.test(line) },
  { id: 'upsellerai-host', test: (line) => /upsellerai\.com/.test(line) },
  { id: 'meezan', test: (line) => /Meezan/i.test(line) },
  { id: 'default-20', test: (line) => /\?\?\s*20\b/.test(line) },
  { id: 'unknown-error-code', test: (line) => unknownCodes(line).length > 0 },
];

// Roman Urdu words only count inside quoted text, not identifiers.
function stripCode(line) {
  const quoted = line.match(/(["'`])(?:\\.|(?!\1).)*\1/g);
  return quoted ? quoted.join(' ') : '';
}

function unknownCodes(line) {
  const found = [];
  const patterns = [/new AppError\(\s*['"]([A-Z0-9_]+)['"]/g, /\bcode:\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(line)) !== null) {
      if (!isKnownCode(match[1])) found.push(match[1]);
    }
  }
  return found;
}

const listFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(js|json)$/.test(entry.name) && !entry.name.includes('package')) out.push(rel);
    }
  };
  SCAN_DIRS.forEach((dir) => fs.existsSync(path.join(ROOT, dir)) && walk(dir));
  SCAN_FILES.forEach((file) => fs.existsSync(path.join(ROOT, file)) && out.push(file));
  return out.filter((file) => !ALLOW_PREFIXES.some((prefix) => file.startsWith(prefix)));
};

const scan = () => {
  const counts = {};
  const samples = {};
  for (const file of listFiles()) {
    const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      for (const rule of RULES) {
        if ((ALLOWED_FILES[rule.id] || []).includes(file)) continue;
        if (!rule.test(line)) continue;
        counts[file] = counts[file] || {};
        counts[file][rule.id] = (counts[file][rule.id] || 0) + 1;
        samples[`${file}|${rule.id}`] = samples[`${file}|${rule.id}`] || index + 1;
      }
    });
  }
  return { counts, samples };
};

const compare = (counts, baseline) => {
  const over = [];
  const under = [];
  const files = new Set([...Object.keys(counts), ...Object.keys(baseline)]);
  for (const file of files) {
    const rules = new Set([...Object.keys(counts[file] || {}), ...Object.keys(baseline[file] || {})]);
    for (const rule of rules) {
      const now = (counts[file] || {})[rule] || 0;
      const allowed = (baseline[file] || {})[rule] || 0;
      if (now > allowed) over.push({ file, rule, now, allowed });
      else if (now < allowed) under.push({ file, rule, now, allowed });
    }
  }
  return { over, under };
};

const main = (argv = process.argv.slice(2)) => {
  const { counts, samples } = scan();
  if (argv.includes('--update-baseline')) {
    const sorted = Object.fromEntries(Object.keys(counts).sort().map((file) => [file, counts[file]]));
    fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`Baseline written for ${Object.keys(sorted).length} files.`);
    return 0;
  }
  const baseline = fs.existsSync(BASELINE_FILE) ? JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')) : {};
  const { over, under } = compare(counts, baseline);
  if (over.length) {
    console.error('Hardcoded values found (more than the baseline allows):');
    over.forEach(({ file, rule, now, allowed }) => console.error(`  ${file}: ${rule} ${now} (allowed ${allowed}) first at line ${samples[`${file}|${rule}`]}`));
    console.error('Move the value to settings or config, or (only for a justified exception) discuss before changing the baseline.');
    return 1;
  }
  if (under.length) {
    console.log(`${under.length} baseline entries are now lower. Refresh with: npm run check:hardcoded -- --update-baseline`);
  }
  console.log('Hardcoded-value guard passed.');
  return 0;
};

if (require.main === module) process.exit(main());

module.exports = { scan, compare, main, RULES, unknownCodes };
