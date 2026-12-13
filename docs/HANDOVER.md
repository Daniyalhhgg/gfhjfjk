# Work order for the next agent

Read this first, then `docs/BUILD-STATUS.md` (what exists today) and `docs/BUILD-PLAN.md` (the owner's full plan).
Everything here was verified against the code on 11 December 2026.

## 1. What this system is

| Part | Folder | What it does |
| --- | --- | --- |
| Backend | `crm-backend-main` | Express + MongoDB. Every decision, price and sentence lives here. |
| Frontend | `hotel_crm_frontend-main` | React (Vite) CRM for the hotel's staff. |
| Bot | `crm-backend-main/n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json` | One n8n workflow. It only moves messages; it decides nothing. |

`docs/feature-inventory.md` lists every screen and job with its files.

## 2. Rules that must not be broken

1. **Never run anything against the production database or the production n8n.** Use staging. Never deploy.
2. **English only in code.** Customer-facing text in any language belongs in message templates; detection words belong in
   keyword lists; both are editable in the CRM. Seed data (`seeds/data/*.json`) is the only place for starting text.
3. **No business value in code**: service names, prices, percentages, timings, bank details, keywords, model names.
   `npm run check:hardcoded` enforces this; it fails when a file goes over its recorded baseline.
4. **One workflow file.** Never create a v2 or a copy. Change the single file, and say in your report that the owner must
   re-import it (staging first, then production). `npm run check:workflow` must pass.
5. **Never remove the staff WhatsApp alerts** (the A1–A8 alerts to the CS team).
6. **Keep every existing page and feature.** Improve them; do not drop them.
7. **Check the prompt and the workflow after every change.** If a change needs either, update it and say so.
8. **Do not delete files** unless the owner asks; propose `git rm` commands instead.
9. The payment-proof AI reader stays **off** (`paymentProof.aiEnabled = false`): this hotel has no model key for it.
10. Tests must pass before you report anything as done: see section 3.

## 3. How to test

```
# backend
cd crm-backend-main
npm test                  # 530 tests
npm run check:hardcoded
npm run check:workflow

# frontend
cd ../hotel_crm_frontend-main
npm test                  # 109 tests
npm run lint
npm run build             # needs VITE_API_URL set
```

Running the backend needs a staging `.env`. Requiring `controllers/bookingController.js` in a plain `node -e` hangs
(it starts the reminder queue), so use `node --check` for a syntax check.

## 4. What is already done

`docs/BUILD-STATUS.md` has the full table. In short: phases 0 to 7 are built, plus the customer brief, the agent
duties and voice, the offers engine, WhatsApp delivery status, the sidebar numbers and the prompt's live context
blocks. Nothing has run against the real database yet.

## 5. What is left, in the order to do it

### A. Before anything else: get today's work live
Follow the release order in `docs/BUILD-STATUS.md`: backend to staging, workflow to staging, run the checks, then
production backend, production workflow, frontend last. Report what the owner must do; never deploy yourself.

### B. Small, safe, finish these first
1. **Service names still in code** (`npm run check:hardcoded` baseline shows them):
   `controllers/menuController.js` (9: the "Wedding Package" validations — check the service's template instead of its
   name), `controllers/bookingController.js` (3), `controllers/weddingController.js` (2).
2. **Wedding texts** (`controllers/weddingController.js`, 48 Urdu and Roman literals: the 10 wedding questions and
   about 15 replies). Move them to `seeds/data/message-templates.json` the way the quotation was moved, so staff can
   edit them. Keep the wording exactly as it is today.
3. **Error codes (P1.6)**: about 141 handlers still answer with their own `message: error.message` instead of a
   catalogue code from `errors/catalog.js`. Convert them in small batches, with a test per batch.

### C. Medium
4. **Dashboard (P6.2, P6.3)**: `src/pages/Dashboard.jsx` is 2,167 lines and still computes charts, inquiries, slots and
   menu leads in the browser. Split it into components and move the numbers to `GET /api/dashboard/metrics`. Keep the
   filters in the URL so a copied link opens the same view.
5. **Workflow literals (P4.5, P4.6)**: the "Workflow settings" node holds `restaurant-1` and `https://api.upsellerai.com`,
   the model names live in nodes (`gemini-2.5`, `mistral-small`), and `categoryRules` is still inside the safety node.
   Move them to n8n environment variables and to Bot → AI settings. **This breaks the bot if the owner does not set the
   variables**, so plan it with the owner and test on staging.
6. **n8n's own chat memory (P4.7)**: the workflow still keeps `n8n_chat_histories` beside the CRM customer brief.
   Remove that node only after staging shows the brief is enough.
7. **P7.8**: menu-lead audiences for Broadcast.

### D. Large, and only after the system is stable live
8. **Phase 8**: design tokens, app shell and routing, sidebar rebuild, installable app, the one export system for every
   page (`P8.8`, with the UTF-8 marker so Urdu opens correctly in Excel), notification and sound settings.
9. **Phase 9**: delete dead files (propose `git rm`, do not delete), shared helpers, split the large files.
10. **Phase 10**: release checklist, monitoring, backups, `RELEASE.md`.
11. **P4.12 (thin workflow)**: move the 73,000 characters of JavaScript out of n8n into the backend and rebuild the
    110 nodes around `POST /api/bot/inbound` and `POST /api/bot/outbound`. Highest risk in the whole plan: it needs a
    working staging bot and the owner's time. Do it last.
12. **P2.8** (bank statement matching) is optional in the plan.

### E. Needs the owner, not an agent
- `WHATSAPP_BUSINESS_ACCOUNT_ID` so the template library can sync with Meta.
- The Meta message log for the numbers that never received a broadcast.
- Deciding whether the live prompt (Bot Instructions page) should be replaced by built-in version 12.
- `git rm -f config/menuCategories.js`, commits, and every deploy.

## 6. When you finish a step

1. Run everything in section 3.
2. Update `docs/BUILD-STATUS.md`: what you built, what is still missing, and a "Workflow impact" line.
3. Say plainly what you did **not** test (no real database, no live WhatsApp) and what the owner must run.
