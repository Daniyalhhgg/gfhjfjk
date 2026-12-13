const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_TEMPLATES } = require("../seeds/messageTemplateSeed");
const { fill } = (() => ({ fill: (text, vars) => String(text).replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, name) => (vars[name] === undefined ? "" : String(vars[name]))) }))();

const byKey = (key) => DEFAULT_TEMPLATES.find((item) => item.key === key);

test("the wedding quotation is a message template in all three languages", () => {
  for (const key of ["wedding_quotation", "wedding_quotation_agree_advance", "wedding_quotation_agree_no_advance"]) {
    const template = byKey(key);
    assert.ok(template, key);
    assert.equal(template.duty, "events");
    for (const language of ["en", "roman", "ur"]) assert.ok(template.texts[language].trim(), `${key} ${language}`);
  }
});

test("every placeholder used in the quotation text is declared and filled", () => {
  const template = byKey("wedding_quotation");
  const vars = Object.fromEntries(template.placeholders.map((name) => [name, `<${name}>`]));
  for (const language of ["en", "roman", "ur"]) {
    const used = [...template.texts[language].matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((match) => match[1]);
    assert.deepEqual(used.filter((name) => !template.placeholders.includes(name)), [], language);
    assert.doesNotMatch(fill(template.texts[language], vars).replace(/<[A-Z_]+>/g, ""), /\{\{/);
  }
  assert.match(fill(template.texts.en, { ...vars, TOTAL: "450,000", CURRENCY: "Rs" }), /Total: Rs 450,000/);
});
