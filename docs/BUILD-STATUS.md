# Build status and release checklist

Written by Claude on 2026-12-10. Claude never deploys, never runs scripts against production and never changes the production n8n. Everything below was tested in a scratch copy only (backend 379 tests, frontend 57 tests, hardcoded-value guards, build). Nothing has been run against the real database, a live page or n8n.

## What is built (in code, not live)

| Step | State | Where |
|---|---|---|
| P0, P1, P2 | Built in earlier sessions | see the plan document |
| P3 Dynamic services | Built: services drive menus, calendars, bookings, dashboard | backend `categoryService`, frontend `useCategories`, Services page |
| P4.1 Language | Backend resolver done. The workflow uses it in 8 nodes | `services/languageService.js`, node "Resolve customer language" |
| P4.2 Message templates | 23 templates in 3 languages, page "Bot Messages & Words" | `seeds/data/message-templates.json` |
| P4.3 Word lists | 6 lists, same page. Booking and wedding language read them | `seeds/keywordSeed.js` |
| P4.4 Prompt template | Placeholders filled from live hotel facts | `services/promptTemplate.js` |
| P4.5 Generic routing | Workflow: one media marker, services from CRM | node "Load services" |
| P4.6 No literals | Workflow: node "Workflow settings" holds URL, API version, restaurant id | |
| P4.9 Reply guard | The claim checks (payment received, booking confirmed or saved, payment details sent, proof on file) are one tested file; the workflow node is generated from it. Wrong-language replies are reported by `POST /api/bot/check-reply` | `services/replyGuardCore.js`, `seeds/data/reply-guard.json`, `node scripts/build-reply-guard.js` |
| P5.1 Activity events | Every create, change and delete of bookings, wedding bookings, menus, services, slots, settings, payment accounts, templates, word lists and staff accounts is recorded (who, when, before, after). Passwords and tokens are never stored, account numbers keep 4 characters. Nobody can edit or delete a line. Read it with `GET /api/activity` (admin and manager) | `models/ActivityEvent.js`, `services/activityLog.js`, `services/activityContext.js` |
| P5.2 Customer profile and notes | Per customer: preferences (diet, children, favourite service, preferred hall), tags, do-not-contact, marketing consent (value, time, who). Notes are `staff` (team only) or `bot` (also given to the AI). Staff routes `/api/customers/:phone/profile` and `/notes`; bot routes `GET /api/bot/customer/:phone` and `POST /api/bot/customer/preferences`. All changes go to the activity history | `models/CustomerProfile.js`, `models/CustomerNote.js`, `services/customerProfileService.js` |
| P4.8 (part) | Repeated WhatsApp message or booking is handled once. If the AI fails, the customer gets a holding message (template `holding_reply`) and the team is asked. Every WhatsApp send is retried 3 times, CRM data loaders 3 times. A failed read receipt or chat-history save no longer stops the reply | `POST /api/chats/whatsapp/claim`, `requestKey` on bookings |
| P4.11 | Child age bands, booking draft, simulator page. The workflow gives the AI the tool `booking_price`; the CRM then asks the questions and writes the price text | `services/childPricing.js`, `bookingDraftService.js`, `bookingQuoteText.js`, default prompt version 10 |
| P5.3 Customer timeline | One list per customer, newest first: messages, bookings, payments, notes, handoffs, reminders, visits, changes, errors. Filter by type, "Show older" for more. `GET /api/customers/:phone/timeline`. Screen: Customers, "Profile" button | `services/customerTimeline.js`, `src/pages/CustomerProfilePage.jsx` |
| P5.4 Booking history and cancel reason | Booking detail shows who changed what and when. Cancelling needs a reason from a list (editable at `GET/PUT /api/settings/cancellation-reasons`) or own text (at least 5 characters, 3 letters). Saved with who cancelled and when; the payment-deadline auto-cancel records "system" | `services/cancellationReasons.js`, `src/components/BookingHistory.jsx`, `src/components/CancellationReasonPicker.jsx` |
| P5.5 Reports | Bookings by source, quotes without booking, payments verified by staff, handoff reasons, bot error rate. Period picker, definition text, CSV export (`GET /api/reports`, `/api/reports/:key?format=csv`). Screen: Overview, Reports | `services/reports.js`, `src/pages/Reports.jsx` |
| P6.1 Metric catalogue and endpoint | `GET /api/dashboard/metrics?period&from&to&dateBasis&services&status&source&compare`. Standard, wedding and corporate bookings are counted together, grouped in MongoDB by hotel-timezone day, status, service and source. Every number has a code and a written definition (`metrics/catalog.js`). Stage-to-status rule for events is one table, same as the Bookings page | `metrics/catalog.js`, `services/dashboardMetrics.js` |
| P6.2 Dashboard on the endpoint | The two old card grids ("all-time" and "performance") are replaced by one panel that asks the server once. Cards show the active period in their title line and an (i) button with the definition | `src/components/dashboard/MetricsPanel.jsx`, `MetricCard.jsx` |
| P6.3 Filter bar | Period (today, 7 days, 30 days, this month, all time, custom), "booked on / event on", services (from the CRM, incl. wedding and corporate), all 7 statuses, source (bot, staff, phone). Saved in the address bar | `src/components/dashboard/MetricsFilterBar.jsx`, `src/utils/metricFilters.js` |
| P6.4 Comparisons | Compared with the equal period just before. When the earlier value is below the minimum (default 5, `Setting.dashboard.minComparisonBase`) the card shows the plain change ("+3, previous 0"); rates show points | `services/dashboardMetrics.js` (`compare`) |
| P6.5 Same numbers everywhere | Customers page "Total bookings" and the sidebar badge read the all-time total from the same endpoint. Bookings page gets the missing "Checked in" and "No-show" tabs | `src/hooks/useBookingTotals.js`, `src/pages/Bookings.jsx` |
| P7.1 WhatsApp errors in plain words | Every Meta error code becomes one of our codes with a message and an action (outside 24 hours, undeliverable number, rate limit, expired token, template fields, template missing, bad media). Only the rate limit is retried | `services/whatsappErrors.js`, `errors/catalog.js` |
| P7.2 Server-side campaigns | "Send now" and schedules both create a campaign on the server and answer at once. A worker sends in batches, one customer at a time, and a failing customer never stops the rest. Stopping a campaign stops sending. Customers marked do-not-contact or who withdrew marketing consent are skipped and counted | `models/BroadcastCampaign.js`, `BroadcastRecipient.js`, `services/broadcastCampaignService.js`, `broadcastWorker.js` |
| P7.3 Result box | Live progress bar, counts per customer and per part (picture, video, voice, file, text), pre-flight warnings, failures grouped by reason with customer names and last four digits, what to do, "Resend failed" and "Export failed list" | `src/components/BroadcastResult.jsx`, `src/utils/broadcastCampaign.js` |
| P7.4 History | Past broadcasts list (manual, scheduled, resend). Failed broadcast messages show in the customer timeline and raise one dashboard notification per campaign | `src/components/BroadcastHistory.jsx`, `services/customerTimeline.js` |
| P7.5 Clean-up | Audience rules moved out of the controller into one service. Venue groups come from a seed file, not code. The browser no longer builds its own audience on the Dashboard; it asks the server only | `services/broadcastAudience.js`, `seeds/data/broadcast-venue-groups.json`, `Dashboard.jsx` |
| P7.6 Template library | Templates are read from Meta, kept in the CRM, given purposes (broadcast, reminder, follow-up, payment) and one default per purpose. Broadcast and reminders pick from the library; the old `.env` names are used only while the library has no approved template | `models/WhatsAppTemplate.js`, `services/whatsappTemplates.js`, `/api/whatsapp-templates` |
| P7.7 Parts are independent | Inside 24 hours the picture/video/voice/file go as free messages and the text as its own message. Outside: media template that carries the text, else the text template. A failed picture or broken video never stops the text | `services/broadcastDelivery.js` |

## Phase 7 limits (read before relying on it)
- No Bull/Redis. The worker claims campaigns from MongoDB (same pattern as the schedule worker), polling every 3 seconds.
- There is no WhatsApp templates screen yet. The list, sync and default choice work through `/api/whatsapp-templates`. Sync needs `WHATSAPP_BUSINESS_ACCOUNT_ID` in `.env`.
- Follow-up and payment messages still use their old way; only broadcast and reminders read the library. P7.8 waits for P8.8 and P9.2.
- Dead code left for P9.5: `components/Broadcast.jsx`, `utils/whatsappDelivery.js`. Some zero-byte placeholder files exist in the repo (`services/broadcastQueue.js`, `services/whatsappBroadcastSender.js`, `models/BroadcastRun.js`, `controllers/broadcastConsentController.js`, `test/whatsappBroadcastSender.test.js`); delete them when convenient.
- Workflow impact of Phase 7: none. The n8n workflow never calls campaign, broadcast or template-sync endpoints.

## Not built yet

- Nothing yet stops a broadcast to a customer marked do-not-contact; that check is added in the broadcast phase (P7).
- Phase 6: the charts, inquiry, slot and menu-lead tabs of the Dashboard still compute in the browser from their own date filter; only the number cards use the server (the big Dashboard.jsx split is not done). The event stage-to-status rule exists twice (server `metrics/catalog.js`, Bookings page) because the repos are separate; a test keeps the server rule and its MongoDB form equal. Event-day basis uses the hotel timezone for the stored date, which is right for hotels east of UTC. There is no screen yet to change the comparison minimum.
- Timeline has no inquiries, quotes or broadcasts yet. The quotes-without-booking report covers only the last 3 days (drafts expire). The P5.5 check "totals match the dashboard" waits for P6.1. P4.7 customer brief, P4.10 agent personas, P4.12 and P4.13.
- P4.9: the workflow does not yet call `/api/bot/check-reply` to regenerate a wrong-language reply once (the check and the error code `REPLY_LANGUAGE_MISMATCH` exist). The slot, menu-picture and child checks stay inside the safety node.
- P4.8: a real message outbox (Bull/Redis queue that keeps unsent messages across restarts) is not built; the workflow retries are the interim. Some HTTP nodes (voice note download, booking saves) still stop the flow on error on purpose, so the customer is not told something false.
- P4.11: the old child-count code is still inside the safety node and the two child nodes (they are a safety net and are not deleted yet). Bookings are saved with the old child policy fields, so age bands change the quote but not the saved booking rules.
- Offers engine (P3.8), phases 5 to 10.

## Release order (owner does this, in this order)

1. Backend: `git rm -f config/menuCategories.js`, then `npm test`, `npm run check:hardcoded`, `npm run dev`. The console must show no "Menu seed failed". The database should then hold 9 categories, 6 keyword lists and 23 message templates.
2. Set the environment values from `.env.example`, including `N8N_API_KEY` and `ALLOWED_ORIGINS`.
3. Deploy the backend to staging first. The new collection `activityevents`, `customerprofiles` and `customernotes` appear and fills as staff work; every save of a watched record now does one extra read. A unique index is created on `Booking.requestKey` (only rows that have a key) and two collections appear: `processedmessages` and `bookingdrafts`.
4. Import `n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json` (the one workflow file, all changes inside; the old version is in git history) into a staging n8n. Do not touch the production workflow yet.
5. Run the staging checks below. Only then repeat steps 3 and 4 in production, backend first.
6. Frontend last.

## Staging checks for the workflow

1. Customer writes in Urdu, then Roman Urdu, then English: each reply is in that language.
2. After a Roman Urdu message, "ok" keeps Roman Urdu. "english please" switches to English.
3. Ask for each service menu (Hi-Tea, Dinner, Wedding, Pool, Rooms, Corporate): the right pictures arrive. Two services in one message: the bot asks which one.
4. Send the same webhook twice: one chat row, one booking.
5. Make a booking: advance amount and payment details are right, and staff alerts A1 to A8 still arrive.
6. Send a payment screenshot and a voice note.
7. Change a Roman Urdu text on Bot Messages & Words: the bot uses it within a minute.
8. Stop the CRM for one minute: the customer still gets a reply (holding reply or handoff), nothing is lost.
8b. Make the AI fail (wrong Gemini key on staging only): the customer gets the holding message in their language and a human-agent request appears in the CRM.

### Checks for the booking_price tool

9. Book Hi-Tea for 7 adults and 2 children: the bot asks date, slot, adults, children (0 is fine), guardian if the policy needs it, then shows the price lines from the CRM and asks to confirm.
10. Answer "7 log, 2 bachay" in one message: the bot asks "7 adults and 2 children, total 9?".
11. Change the guest count after the price: the bot shows the new total.
12. Say yes: a pending booking is saved with the same total as the quote.
13. Rooms, wedding and corporate bookings still follow the old flow.
14. If the tool fails (stop the CRM), the bot falls back to the normal flow and does not invent a price.

If any check fails, keep the old workflow and send the failing step to Claude.

## Open owner questions

Advance for services with the advance switched off (20% or none), payment accounts, default language, whether the three folders become one repository, bank statement matching, what `upseller-ai` is, which branch to release from.
