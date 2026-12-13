#!/usr/bin/env node
// Contract check between the n8n workflow and this backend (plan rule 13, step P1.1).
// Fails when:
//   1. the workflow calls a CRM URL that no backend route serves (same method and path),
//   2. a node that calls the CRM has no header-auth credential,
//   3. a node that calls the CRM has no timeout or no error branch more often than the saved baseline allows.
// Run: npm run check:workflow   (add -- --update-baseline after fixing nodes, to lower the baseline)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const WORKFLOW = path.join(root, 'n8n-workflows', "Hotel d'GATES - WhatsApp AI Booking Bot.json");
const BASELINE = path.join(__dirname, 'workflow-baseline.json');

const readText = (file) => fs.readFileSync(file, 'utf8');

// Mount points from server.js: app.use('/api/x', require('./routes/y')).
const readMounts = () => {
  const source = readText(path.join(root, 'server.js'));
  const mounts = [];
  const pattern = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*(?:[A-Za-z_.()'"\/]*?)require\(\s*['"]\.\/routes\/([A-Za-z0-9_]+)['"]\s*\)/g;
  let match;
  while ((match = pattern.exec(source))) mounts.push({ prefix: match[1], file: `${match[2]}.js` });
  const named = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*([A-Za-z]+Routes)\s*\)/g;
  while ((match = named.exec(source))) {
    const variable = new RegExp(`const\\s+${match[2]}\\s*=\\s*require\\(\\s*['"]\\.\\/routes\\/([A-Za-z0-9_]+)['"]`).exec(source);
    if (variable) mounts.push({ prefix: match[1], file: `${variable[1]}.js` });
  }
  return mounts;
};

const readRoutes = () => {
  const routes = [];
  for (const mount of readMounts()) {
    const file = path.join(root, 'routes', mount.file);
    if (!fs.existsSync(file)) continue;
    const source = readText(file);
    const pattern = /router\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\2/g;
    let match;
    while ((match = pattern.exec(source))) {
      const full = `${mount.prefix}${match[3] === '/' ? '' : match[3]}`.replace(/\/+$/, '');
      routes.push({ method: match[1].toUpperCase(), regex: new RegExp(`^${full.replace(/:[A-Za-z0-9_]+/g, '[^/]+')}$`), label: `${match[1].toUpperCase()} ${full}` });
    }
  }
  return routes;
};

const crmPathOf = (node) => {
  const url = String((node.parameters && node.parameters.url) || '');
  if (!/crmBaseUrl/.test(url)) return null;
  const found = /(\/api\/[A-Za-z0-9\/_\-:]+)/.exec(url);
  if (!found) return null;
  // A path that ends where an expression starts, e.g. /api/human-mode/check/{{ phone }}, keeps one parameter segment.
  const rest = url.slice(url.indexOf(found[1]) + found[1].length);
  return /^\s*['"]?\s*\+|^\s*\{\{/.test(rest) ? `${found[1].replace(/\/+$/, '')}/:value` : found[1].replace(/\/+$/, '');
};

const analyse = () => {
  const workflow = JSON.parse(readText(WORKFLOW));
  const routes = readRoutes();
  const result = { missingRoutes: [], noAuth: [], noTimeout: [], noErrorBranch: [], checked: 0 };
  for (const node of workflow.nodes) {
    if (node.type !== 'n8n-nodes-base.httpRequest') continue;
    const crmPath = crmPathOf(node);
    if (!crmPath) continue;
    result.checked += 1;
    const method = String(node.parameters.method || 'GET').toUpperCase();
    const known = routes.some((route) => route.method === method && route.regex.test(crmPath));
    if (!known) result.missingRoutes.push(`${node.name}: ${method} ${crmPath}`);
    const hasAuth = node.parameters.authentication === 'genericCredentialType' && node.parameters.genericAuthType === 'httpHeaderAuth' && node.credentials && node.credentials.httpHeaderAuth;
    if (!hasAuth) result.noAuth.push(node.name);
    if (!(node.parameters.options && node.parameters.options.timeout)) result.noTimeout.push(node.name);
    if (!['continueErrorOutput', 'continueRegularOutput'].includes(node.onError)) result.noErrorBranch.push(node.name);
  }
  return result;
};

const main = () => {
  const result = analyse();
  const baseline = fs.existsSync(BASELINE) ? JSON.parse(readText(BASELINE)) : { noTimeout: 0, noErrorBranch: 0 };
  const failures = [];
  if (result.missingRoutes.length) failures.push(`The workflow calls URLs the backend does not serve:\n  ${result.missingRoutes.join('\n  ')}`);
  if (result.noAuth.length) failures.push(`Nodes that call the CRM without the header-auth credential:\n  ${result.noAuth.join('\n  ')}`);
  if (result.noTimeout.length > baseline.noTimeout) failures.push(`Nodes without a timeout: ${result.noTimeout.length} (allowed ${baseline.noTimeout}). Add a timeout to the new node.`);
  if (result.noErrorBranch.length > baseline.noErrorBranch) failures.push(`Nodes without an error branch: ${result.noErrorBranch.length} (allowed ${baseline.noErrorBranch}). Set "On error" on the new node.`);
  if (process.argv.includes('--update-baseline')) {
    fs.writeFileSync(BASELINE, `${JSON.stringify({ noTimeout: result.noTimeout.length, noErrorBranch: result.noErrorBranch.length }, null, 2)}\n`);
    console.log('Workflow baseline updated.');
  }
  console.log(`Checked ${result.checked} CRM calls in the workflow.`);
  if (failures.length) {
    console.error(failures.join('\n\n'));
    process.exit(1);
  }
  if (result.noTimeout.length < baseline.noTimeout || result.noErrorBranch.length < baseline.noErrorBranch) {
    console.log('The baseline is now lower than before. Refresh with: npm run check:workflow -- --update-baseline');
  }
  console.log('Workflow contract check passed.');
};

if (require.main === module) main();
module.exports = { analyse, readRoutes, crmPathOf };
