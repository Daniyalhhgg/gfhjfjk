# Hotel d'GATES CRM — the build plan (11 phases, 84 steps)

This is the owner's plan document, saved into the repository so every agent and every person reads the same thing
(step P1.0 asked for it). The wording is the owner's; only the line breaks were added to make it readable.

The live status of each step is in `docs/BUILD-STATUS.md`, and the work still to do is in `docs/HANDOVER.md`.

---

Hotel d'GATES CRM: Final build plan (fully dynamic, step by step) · How to use this document This plan turns the Hotel d'GATES CRM (backend gfhjfjk-main , frontend hotel_crm_frontend-main , n8n workflow Hotel d'GATES - WhatsApp AI Booking Bot.json ) into a fully dynamic, reliable, responsive system in 1 1 phases and 84 steps. Each step is small enough to finish, test and commit on its own. To run a step , open the project in VS Code with Claude Code, attach this document, and type the step's trigger exactly: Claude then does only that step and stops. Other triggers: Trigger What Claude does RUN STEP <id> Implements one step, runs its checks, commits on the current branch, reports what changed RUN PHASE <n> Runs every unticked step of that phase in order, stopping at the first failure PLAN STEP <id> Lists the files and changes it would make, without editing anything VERIFY STEP <id> Re-runs that step's checks on the current code and reports pass or fail STATUS Lists ticked and unticked steps and the next step to run ROLLBACK STEP <id> Reverts that step's commit Order matters. Steps list what they depend on. Phase 0 runs first, before anything else, because it closes holes that are open in production today. After a step passes , tick its box in this document. Every step ends with acceptance checks; a step is done only when all of them pass. Each step block contains: the trigger, depends on, why, what to change (files), acceptance checks. File paths are relative to the backend root ( be/ ), the frontend root ( fe/ ) or the workflow ( n8n/ ). Suggested order of sessions. The whole plan is several weeks of work; run it in sessions and test each phase on staging before production. Session Steps Owner actions after 1 (first evening) Phase 0 ( RUN PHASE 0 ), then P10.1 staging, P1.0 structure, P1.1–P1.3 Deploy Phase 0 to production at once; delete unknown admin accounts; re-import workflow (P0.3) 2–3 Rest of Phase 1 (config, timezone, WhatsApp client, errors, logger, guard) Test on staging 4–5 Phase 2 (roles, prices, advance, payment accounts, proof recognition) Enter payment accounts in the CRM 6–8 Phase 3 and Phase 5 (services, slots, menus, offers, history) Check services and menus 9–12 Phase 4 (bot), then P4.13 prompt Re-import the thin workflow; approve Meta templates 13–16 Phases 6, 7, 8 (dashboard, broadcast, pages, sidebar, exports, notifications) Approve design screenshots (P8.1) 17–18 Phases 9 and 10 (cleanup, operations) Production release with RELEASE.md Before the first session in VS Code: create branch feature/dynamic-crm , export this document as Markdown into docs/ , then start with PLAN STEP P0.1 and RUN STEP P0.1 . Ground rules for every step These rules apply to every step. A step that breaks one of them is not done. English only in code. Identifiers, comments, logs, error codes and test names are English. No Urdu script and no Roman Urdu words appear in any .js , .jsx or workflow code node. Customer-facing text in any language lives in the database (message templates, keyword lists) or in seed-data/*.json . Nothing business-related is hardcoded. Services, slots, prices, percentages, hotel name, logo, timezone, currency, bank details, keywords, messages, AI model names and limits come from the database or configuration. Database: anything staff change in the CRM. .env / n8n environment: secrets and deployment values (API URL, WhatsApp version, keys, allowed origins, hotel id). Code: only logic (status flow, validation rules). One source of truth. A value or helper exists in exactly one place. A second copy is deleted in the same step that creates the shared one. Fail safe, never silent. Every failure throws an AppError with a catalogue code, is logged with a reference id, and shows in the CRM error box or Error Log. The customer always receives a reply in their language. Every change is recorded. Any create, update or delete of business data writes an ActivityEvent (who, when, before, after). Migrations are safe. Seed scripts are idempotent. Old constants stay as a fallback until the database value is confirmed (shadow read for one week), then are removed. Records that old data refers to are deactivated, never deleted. Git discipline. Work on branch feature/dynamic-crm (never main / master ). One commit per step, message P<phase>.<step>: <summary> . No secrets in commits. Tests. Backend: node --test (add a test script to package.json in P1.1). Every step adds or updates tests for what it changed. All tests pass before commit. No deploy. Claude never deploys, never runs scripts against the production database, and never changes production n8n. The owner deploys and re-imports the workflow. Guard check passes. From P1.8 onward, npm run check:hardcoded must pass on every commit. Rule 11: no WhatsApp alert is ever removed. Every alert that reaches staff on WhatsApp today keeps working through every step of this plan, with the same recipient setting, the same support-hours behaviour and at least the same information. Steps may move an alert to a new place (backend instead of n8n, template instead of code text), never drop it. Each alert has a regression test, run in CI from P1.1 onward. # Staff WhatsApp alert today Sent by Recipient setting Carries New home A1 Customer needs a human agent n8n "Alert CS team on WhatsApp" Support → human_request number, fallback WHATSAPP_CS_TEAM_NUMBER customer number, last message notification event human_agent_requested (P8.9), sent by backend (P4.12) A2 Human or information request created in CRM with notify on agentRequestController → notifyCsTeam human_request request details same event, backend A3 New pending booking from the bot createBookingFromWhatsApp → notifyCsTeam ( pendingBookingCaption ) booking_issue booking summary event booking_received A4 Payment screenshot received, image forwarded capturePaymentScreenshot → notifyCsTeam payment_alert screenshot + booking caption (standard, wedding, corporate) event payment_proof_received A5 Payment proof confirmed by customer text confirmPaymentProof → notifyCsTeam payment_alert booking caption event payment_proof_received A6 Customer declined the advance declineAdvancePayment → notifyCsTeam ( csDeclineCaption ) payment_alert booking + reason event advance_declined A7 Payment account missing when booking saved n8n "Report missing payment account (CRM + CS)" human_request booking, customer event payment_account_missing (critical) A8 Booking could not be saved n8n "Report booking problem (CRM + CS)" human_request order, customer, error event booking_save_failed What changes for these alerts: text moves to MessageTemplate (channel staff ), sending moves to whatsappClient with retries (a failed alert is retried and shows in Error Log instead of being lost), and the CRM Notifications settings (P8.9) can add more numbers per alert type and new alerts (cancellation, booking changed, wedding enquiry, critical system errors). The three existing recipient numbers ( payment_alert , human_request , booking_issue ) and the support-hours schedule keep working unchanged; WHATSAPP_CS_TEAM_NUMBER stays as fallback until the settings are filled. Rule 12: no feature or page is removed, and the design stays. Every page, button, tab, filter, setting, export, alert and bot behaviour that works today still works after every step, in the same look. Steps may improve, fix, move or add; they never take a feature away. Code that is unused (P9.5) or replaced by an equal or better version (for example browser-stored broadcast jobs replaced by server jobs) may be deleted only after the replacement is live and tested. These pages exist today and all stay (sidebar items and sub-pages): Area Pages that stay Overview Dashboard (Overview, Inquiries, Slots, Menu Leads tabs), Revenue History AI agents Agent cards with their assigned pages, Manage AI Agents, Bot Instructions Customer support Human Agent Requests, Support Workflow, Customer Inquiries, Follow-up Reminders Customers and chats Customers, Broadcast Messages, WhatsApp Chats, Customer Details (Declined) Bookings All Bookings, Today's Welcome Follow-ups, Wedding Bookings, Corporate Bookings, Booking and Payment Policy, Event payment review Hotel setup Hotel Information, Child Policies, Availability Calendar (per service, rooms, corporate halls), Menus and Packages (per service, rooms, wedding halls) Rules for keeping them: Before P1.0 a feature inventory is written ( docs/feature-inventory.md ): every page, its buttons, tabs, filters, exports and settings, with a screenshot. It is the checklist for Rule 12. Any merge in this plan (one booking page with tabs, one calendar with a switcher, Human Agent Requests inside Inbox, Declined as a customer filter, Child Policies inside each service, the 7-group sidebar) happens only after the owner approves it in P8.1. Until then each page keeps its own menu item. After a merge, the old menu item and its URL still open the same screen (a redirect or a shortcut), so nothing is lost. Every step's commit lists which inventory items it touched and confirms they still work; P8.4 attaches before and after screenshots per page. The final checklist includes a full pass of the feature inventory. Rule 13: check and update the workflow in every step. The n8n workflow calls about 20 backend endpoints and reads their fields, so a backend change can silently break the bot. Every step ends with a workflow check, and any needed workflow change is made in the same step, never later. Procedure at the end of every step (part of RUN STEP ): Find the impact. Search the workflow JSON ( apps/n8n/workflow.json ) for every endpoint, field, error message, setting key and literal the step changed (routes, request or response fields, status names, error codes, template keys, service names, restaurant-1 , URLs). Update together. If anything is affected, edit the workflow in the same commit: URLs, request bodies, expressions that read response fields, IF / Switch conditions, credentials. Keep backward compatibility on the backend (old field kept until the new workflow is imported) so production never breaks between deploy and import. Contract test. npm run check:workflow (added in P1.1, extended as steps go): every URL path the workflow calls exists in the backend routes; every field the workflow reads exists in that route's response schema ( packages/shared/schemas ); every field it sends is accepted; every node calling the CRM has the auth credential, a timeout and an error branch. Run it. Replay the recorded test conversations (normal question, booking with children, payment screenshot, human request, voice note, follow-up) against staging through the workflow; all must pass. Report. The step report and commit message end with a Workflow impact line: "none" or the list of changed nodes, plus the owner action "re-import workflow.json version N on staging, then production". The workflow file carries a version number in its name and notes; System status shows the deployed version. The final checklist includes the replay of all recorded conversations through the deployed workflow. Target code structure The code is organised by business feature, not by file type, in one repository with three apps and one shared package. Every new file in every step goes where this section says. Today the backend is sorted by type (19 route files, 23 controllers, 17 services, 18 models) with business logic inside controllers ( bookingController.js 1,872 lines, weddingController.js 1,426, corporateController.js 832), inconsistent names ( Humanmodecontroller.js , Humanmoderoutes.js , Reminderspage.jsx ) and a stray tatus file. The frontend has 28 page files, some over 800 lines ( Dashboard.jsx 2,362, MenuPage.jsx 1,050, Bookings.jsx 858, SlotCalendar.jsx 844), and 4 unused components. Backend and frontend are separate repositories, so error codes, event names and validation rules are written twice. Inside every backend module the same five files, one job each: Inside every frontend feature: pages/ (route screens, under 300 lines), components/ (feature parts), api.js (calls for this feature), hooks.js (data hooks), __tests__/ . Rules (enforced by lint in CI): A module uses another module only through that module's service, never its model. Controllers contain no business rules; services contain no req / res . Files: kebab or dot case for backend ( booking.service.js ), PascalCase for React components; no file over 600 lines, no function over 80 lines. Request validation with zod schemas from packages/shared ; the same schema validates forms in the web app. Error codes, event names and permissions exist once, in packages/shared . Imports between features in the web app only through shared/ or the feature's index.js . Each folder has a short README.md saying what it owns. Every module and feature has tests; coverage reported in CI.

### P1.0 Move to the target structure
*Trigger:* `RUN STEP P1.0`
 · run first in Phase 1, right after Phase 0 

**Change:**  create the monorepo layout; move existing files into apps/api , apps/web , apps/n8n and their modules or features without changing behaviour (moves and import paths only); rename inconsistent files; add ESLint rules for boundaries ( eslint-plugin-boundaries ), file and function size; add packages/shared with the first shared files (error codes, event catalogue, permissions). Large controllers are split into controller + service as their feature steps touch them (P2.2, P3.x, P4.x), and fully by P9.3. 

**Check:**  all existing tests pass; the app runs on staging exactly as before; lint passes with the boundary rules on (existing violations listed in a baseline file that later steps shrink to zero).

## Phase 0: Emergency security fixes These holes are open in production now. Run this phase first and deploy it alone, before any other phase.

### P0.1 Close public admin registration
*Trigger:* `RUN STEP P0.1`
 

**Why:**  POST /api/auth/register has no protection. Anyone on the internet can create an admin account for restaurant-1 and is logged in at once, with full CRM access. 

**Change:**  routes/authRoutes.js , controllers/authController.js . Remove the public route. Admin accounts are created only by an existing admin ( POST /api/admins , admin role) or by createAdmin.js from the server shell. Add login rate limiting (5 failed attempts per 15 minutes per IP and per email, then lock for 15 minutes). 

**Check:**  unauthenticated POST /api/auth/register returns 404; a manager cannot create admins; 6th wrong password returns 429. Owner action after deploy: review the admins collection and delete any account you do not recognise.

### P0.2 Fail-closed bot authentication
*Trigger:* `RUN STEP P0.2`
 

**Why:**  22 checks use if (process.env.N8N_API_KEY && key !== ...) , which lets every request through when the key is missing. Comparison is not constant-time. 

**Change:**  new middleware/botAuth.js (rejects when the key is unset or wrong, uses crypto.timingSafeEqual ). Apply it at route level to every bot route. Delete the 22 inline checks and requireN8nKey . 

**Check:**  every bot route returns 401 without a valid x-api-key , also when N8N_API_KEY is unset; grep finds no inline key checks.

### P0.3 Protect the two open write endpoints
*Trigger:* `RUN STEP P0.3`
 · depends on P0.2 

**Why:**  POST /api/webhook/live-event (can create bookings and push dashboard alerts) and POST /api/chats/whatsapp (writes chat for any number) have no authentication at all. 

**Change:**  apply botAuth to both, plus GET /api/human-mode/check/:phone . In the n8n workflow, attach the existing header-auth credential to the 9 nodes that call these without it: "Check support mode before media processing", "Save hand-off in chat history", "Is a person handling this chat?", "Save message for the agent (bot stays silent)", "Save payment-details reply in chat history", "Save booking-problem reply in chat history", "Save menu chat in history", "Save chat in CRM", "Save child-policy follow-up in chat history". 

**Check:**  the endpoints return 401 without the key; a test run of the workflow still saves chats. Owner action: re-import the workflow and deploy backend and workflow together.

### P0.4 Tenant never comes from the request
*Trigger:* `RUN STEP P0.4`
 · depends on P0.2 

**Why:**  28 controller paths read restaurantId from req.body or req.query , so a caller chooses the hotel. 

**Change:**  admin routes use req.admin.restaurantId ; bot routes use req.restaurantId set by botAuth (from DEFAULT_RESTAURANT_ID for now). Ignore any restaurantId in body or query. 

**Check:**  a request with restaurantId=other still reads and writes the configured hotel.

### P0.5 Allowed origins and cookie safety
*Trigger:* `RUN STEP P0.5`
 

**Why:**  the preview pattern hotelcrmfrontend[a-z0-9-]*\.vercel\.app matches any stranger's Vercel project. The auth cookie is SameSite=None with credentials, so such a site can act as a logged-in staff member. Localhost origins are allowed in production. 

**Change:**  config/allowedOrigins.js reads only ALLOWED_ORIGINS and ALLOWED_ORIGIN_PATTERNS (patterns must include the team suffix, e.g. -daniyal1.vercel.app ). Localhost only when NODE_ENV !== "production" . Delete the copy in realtime/socket.js . Use SameSite=Lax when frontend and API share the parent domain upsellerai.com . 

**Check:**  a request from https://hotelcrmfrontend-evil.vercel.app gets 403; the CRM still logs in.

### P0.6 Stop leaking internals
*Trigger:* `RUN STEP P0.6`
 

**Why:**  135 handlers return error.message to the browser; production logs print customer messages and config. 

**Change:**  temporary global error handler in server.js that returns a generic message plus a reference id for any 500 and logs the detail. (The full error system arrives in P1.6.) 

**Check:**  a forced database error shows no stack, query or message text in the response.

## Phase 1: Foundations Shared building blocks that every later phase uses. No visible feature changes yet.

### P1.1 Test and lint setup
*Trigger:* `RUN STEP P1.1`
 

**Change:**  add "test": "node --test" to backend package.json ; add Vitest and React Testing Library to the frontend. Remove express and socket.io from frontend dependencies. Fix the Windows-only dev script ( set NODE_OPTIONS=... ) with cross-env . 

**Check:**  npm test passes in both projects; existing 16 backend tests still pass.

### P1.2 Configuration and startup validation
*Trigger:* `RUN STEP P1.2`
 

**Change:**  new config/env.js validates once at start: MONGODB_URI , JWT_SECRET , WHATSAPP_ACCESS_TOKEN , WHATSAPP_PHONE_NUMBER_ID , WHATSAPP_API_VERSION , N8N_API_KEY , ALLOWED_ORIGINS , DEFAULT_RESTAURANT_ID , REDIS_URL , Cloudinary keys. Fill .env.example (currently 5 bytes) with every key and a comment. Frontend production build fails if VITE_API_URL is missing (remove the api.upsellerai.com fallback in utils/constants.js ). 

**Check:**  server exits with a readable message when a key is missing.

### P1.3 Tenant constant
*Trigger:* `RUN STEP P1.3`
 

**Change:**  config/tenant.js exports DEFAULT_RESTAURANT_ID . Replace all 47 "restaurant-1" literals in 28 backend files and 2 in the frontend. 

**Check:**  grep "restaurant-1" finds only seed data and tests.

### P1.4 Hotel settings and timezone helper
*Trigger:* `RUN STEP P1.4`
 

**Change:**  Setting.hotel = { name, logoUrl, timezone, currency, currencySymbol, locale, defaultLanguage, brandColor } . New services/hotelConfig.js with getHotel() (60 s cache, cleared on save), todayKey() , formatMoney() , formatDate() . Replace 13 Asia/Karachi literals in 10 backend files and 13 in 7 frontend files. Extend GET /api/settings/hotel-info/public ; frontend hook useHotel() . 

**Check:**  changing the timezone setting moves "today" in dashboard, slots, reminders and payment deadlines together.

### P1.5 One WhatsApp client
*Trigger:* `RUN STEP P1.5`
 

**Change:**  services/whatsappClient.js owns every Graph API call ( sendText , sendImage , sendDocument , sendTemplate , markRead , getMedia , uploadMedia ), version from WHATSAPP_API_VERSION , 10 s timeout, retries with backoff for 429/5xx, maps Meta error codes to catalogue codes (see P7.1). Replace the 19 hand-built graph.facebook.com/v18.0 calls in 8 files and delete the duplicate sendWhatsAppText . In n8n, the 6 Graph URLs use {{$env.WHATSAPP_API_VERSION}} . 

**Check:**  grep graph.facebook.com finds only whatsappClient.js .

### P1.6 Error system
*Trigger:* `RUN STEP P1.6`
 · depends on P1.2 

**Change:**  errors/catalog.js (code, severity, httpStatus, actionKey); AppError class; global handler returning { success:false, error:{ code, message, severity, refId, action } } ; messages for each code and language in the MessageTemplate collection (P4.2) with an English fallback in the catalogue until then. Replace the 135 error.message responses and the 532 ad-hoc error responses. Frontend: one ErrorBox / toast component and an axios interceptor that shows any error from the API. Replace 103 setError , 9 alert() and 14 confirm() (confirm becomes a ConfirmDialog ). 

**Check:**  every API error has a catalogue code; a build-time test fails if code uses an unknown code.

### P1.7 Logger and Error Log
*Trigger:* `RUN STEP P1.7`
 · depends on P1.6 

**Change:**  structured logger (pino) with levels; production level info , no customer message text. Replace 112 backend and 48 frontend console.log . ErrorEvent collection (code, refId, route, actor, customer, booking, context, count). New Settings → Error Log page with filters (code, date, customer) and counts per code. n8n error branches post to POST /api/errors/report . 

**Check:**  a forced error appears in Error Log with its refId within 5 s.

### P1.8 Hardcoded-value guard
*Trigger:* `RUN STEP P1.8`
 

**Change:**  scripts/check-hardcoded.js ( npm run check:hardcoded ), run in CI and pre-commit. Fails on: Urdu script characters; Roman Urdu words from a list; service names; restaurant-1 ; Asia/Karachi ; graph.facebook.com outside the client; api.upsellerai.com ; Meezan ; ?? 20 ; hex colours outside tokens.css ; unknown error codes. Allow-list: seed-data/ , test/ . 

**Check:**  the guard passes on the cleaned code and fails when a literal is added back.

## Phase 2: Money correctness and payment accounts The customer must never be quoted or charged a wrong amount, and bank details must be safe to change from the CRM.

### P2.1 Roles and permissions
*Trigger:* `RUN STEP P2.1`
 

**Why:**  Admin.role ( admin , manager ) exists but no route checks it. 

**Change:**  middleware/requireRole.js ; a permission map in one file (e.g. payment_accounts.edit: [admin] , services.edit: [admin, manager] ). New Settings → Staff and roles page: invite staff, set role, deactivate, reset password. Frontend hides actions the role cannot do. 

**Check:**  a manager gets 403 on admin-only routes; tests per permission.

### P2.2 Server computes every price
*Trigger:* `RUN STEP P2.2`
 · depends on P3.1 for categories (can start with current names) 

**Why:**  createBookingFromWhatsApp saves totalAmount exactly as the AI sent it for every non-room booking. 

**Change:**  services/pricing.js computes total = menu price × billable guests (after child policy) + selected items + tax, using the live menu. The AI total is only compared: a difference over Rs 1 blocks the booking, sends the customer a holding reply in their language and creates a CS alert PRICE_MISMATCH . Same for wedding and corporate quotations. 

**Check:**  tests with child policy on and off, tax on and off; a wrong AI total never reaches the database.

### P2.3 Advance percentage from one function
*Trigger:* `RUN STEP P2.3`
 

**Why:**  19 ?? 20 fallbacks in booking, wedding and corporate controllers; policyForCategory forces 20% on categories that are disabled in the policy; the workflow payment reply contains a literal 20% . 

**Change:**  getAdvancePercent(categoryName) : service value, else hotel policy, else 0 with an Error Log entry ADVANCE_POLICY_MISSING . Fix the disabled-category bug (no advance required). Saved bookings keep their snapshot advancePercent . Remove all ?? 20 and the workflow literal. 

**Check:**  changing the policy to 30% changes new quotes, bot text and payment messages; old bookings keep their saved percent.

### P2.4 Payment Accounts page
*Trigger:* `RUN STEP P2.4`
 · depends on P2.1 

**Change:**  PaymentAccount { type: bank|jazzcash|easypaisa|raast, bankName, accountTitle, accountNumber, iban, instructions, services[] (empty = all), isDefault, active } . Page Settings → Payment Accounts : list, add, edit, deactivate; masked numbers with a Show button; IBAN format check ( PK + 22 characters); customer preview in en / roman / ur. Safety: admin only; re-type IBAN and enter password to save; audit event with masked before/after; dashboard notification to all admins and optional WhatsApp alert to CS; "recently changed" badge for 24 hours. 

**Check:**  a manager can view but not edit; each change appears in Activity Log and notifies admins.

### P2.5 One payment-details service
*Trigger:* `RUN STEP P2.5`
 · depends on P2.4 

**Change:**  services/paymentAccountService.js replaces the two readers in bookingController and weddingController ( readEnv / readPaymentEnv , paymentInstructions , weddingPaymentInstructions ). Remove the Meezan Bank default. Fallback to .env until shadow read is clean, then remove the PAYMENT_* variables. Each booking stores a snapshot of the account sent to the customer. 

**Check:**  payment message for standard, wedding and corporate bookings uses the database account; no account configured → existing "team will share details" path plus CS alert.

### P2.6 Structured offer rules
*Trigger:* `RUN STEP P2.6`
 

**Why:**  wedding hall-rental waiver and free room are found by searching perk text for "hall rental" and "standard room", with 75 / 100 guest fallbacks in code. 

**Change:**  perk = { type: hall_waiver|free_room|discount|custom, minimumGuests, value, text } ; migration maps existing perks; the menu editor shows the fields. 

**Check:**  renaming a perk's text does not change the price; thresholds come from the record.

### P2.7 Payment proof recognition
*Trigger:* `RUN STEP P2.7`
 · depends on P2.4, P2.5, P4.2, P4.8 

**Why:**  services/whatsappMediaIntent.js treats any image as payment proof when the customer has a pending booking and, within the last 7 days ( PAYMENT_PROOF_REQUEST_WINDOW_MS ), a bot message matched a regex such as "send … screenshot". So a photo of a hall, an ID card, an old receipt or a meme becomes "payment proof", the booking moves to payment verification and staff get alert A4. After 7 days a real proof is not recognised. The decision depends on the wording of the bot's earlier message. 

**Change:**  every inbound image or PDF from a customer with an unpaid booking goes through paymentProofService : Classify with a vision model (model from AI settings): is it a payment confirmation (bank app, JazzCash, Easypaisa, Raast, deposit slip)? Extract amount, date and time, transaction id, sender name, receiving account title and last digits, bank. Store result and confidence. Match : amount against the advance due (tolerance in settings), receiving account against the hotel's Payment Accounts, payment date after the booking was created, which open booking it fits (by amount when there are several). Duplicate check : the same image (perceptual hash) or the same transaction id already used on another booking is flagged. Decide : Clear proof, one matching booking → attach, status proof_received , alert A4 with the extracted fields and check results, customer template "proof received, team is verifying". Clear proof, several open bookings → ask which booking (WhatsApp buttons listing them). Clear proof, amount or account does not match → attach, flag the mismatch to staff in A4, same customer reply. Not a payment document → do not touch the booking; save it in chat and let the bot reply normally. Unsure → ask the customer with buttons "Is this your advance payment screenshot? Yes / No". No fixed 7-day window: proof is accepted while the booking has an unpaid advance and is not cancelled; after the payment deadline, follow the payment policy (alert staff, auto-cancel or keep). Never automatic verification: the extraction only helps staff. The Payment review page shows the screenshot beside the extracted fields and ticks (amount, account, date, duplicate); staff press Verify or Reject. Settings: AI classification on/off, amount tolerance, ask-before-attach on/off. Customer texts in MessageTemplate . Alert A4 keeps working (Rule 11) and now includes the check results. 

**Check:**  a test set of at least 40 images (real-format receipts from major Pakistani banks and wallets, plus menus, hall photos, ID cards, memes, old and duplicate receipts) gives the expected decision; a non-payment photo never changes a booking; a reused receipt is flagged; a proof sent 10 days after the booking is still attached while the advance is unpaid. P2.7, other pictures (customer sends an image that is not a payment proof): Situation What happens Bot asked for the payment screenshot; customer sends a different photo Booking unchanged, no staff alert. Bot replies from a template: "This doesn't look like a payment screenshot. Please send the advance payment screenshot here." The photo stays in the chat. Customer then insists ("yehi payment hai") or taps Yes Image attached as "customer says proof, AI not sure"; booking status unchanged; staff get alert A4 marked needs review and decide. Photo with a question (hall, food, location, menu) The vision step gives the bot a one-line description ("photo of a banquet hall"); the bot answers the question normally. ID card or other personal document Stored privately (P10.6), not forwarded in WhatsApp alerts, bot says it received it and staff will look if needed. Same non-payment image sent again, or many images quickly One reply, no repeated alerts (de-duplicated by image hash and message batching, P4.12). No unpaid booking at all Normal media handling; payment logic is not run. 

**Check:**  these six cases are part of the 40-image test set. What the AI does and does not do in P2.7. The vision model only reads the image and returns fields as JSON (example below); the server runs the checks; staff verify. The AI cannot prove that money arrived and cannot reliably detect an edited screenshot, so staff always confirm the transaction in the bank app or statement before pressing Verify. Staff see the result as ticks in alert A4 and on Payment review: Amount ✓ · Account ✓ · Date ✓ · New transaction ✓. Blurry or cropped images get low confidence and go to the "unsure" path.

### P2.8 Bank statement matching (optional)
*Trigger:* `RUN STEP P2.8`
 · depends on P2.7 Purpose: let the system show "found in bank statement" so staff do not have to open the bank app for every proof. 

**Change:**  Payments → Statements page; staff upload the bank or wallet statement (CSV, Excel or PDF) daily; a parser per bank format (configurable column mapping, saved per account); each statement line is matched to proofs by transaction id, else amount + date window + sender name; result "Matched with statement" on the booking, unmatched proofs listed after 24 hours. Every upload recorded in Activity Log. Later option: direct bank or wallet merchant API (JazzCash, Easypaisa or the hotel's bank) if the provider offers one; confirm with the hotel's bank before building. 

**Check:**  a sample statement with 50 lines matches the known proofs exactly; an amount that appears twice on the same day is not auto-matched without a transaction id.

## Phase 3: Dynamic services, slots and menus After this phase, staff add a new "slot" service (date, time slot, guests, price) from the CRM and it works in bookings, slots, dashboard, broadcast and the bot with no code change. Rooms, weddings and corporate keep their own flows.

### P3.1 Category model and API
*Trigger:* `RUN STEP P3.1`
 

**Change:**  Category { restaurantId, name, icon, color, kind: slot|room|event|walkin, timeSlots[{label,startTime,endTime,capacity}], minGuests, maxGuests, advancePercent|null, childPolicy, aliases{en[],roman[],ur[]}, mediaEnabled, active, sortOrder } , unique (restaurantId, name) . services/categoryService.js (list, get, assertValid, 60 s cache cleared on save). API: GET /api/categories (admin), GET /api/categories/public (bot), POST , PUT , PATCH /:id/active (role-checked). Migration: idempotent seed of the 9 current names from config/menuCategories.js . Reconcile Wedding (Slot) and Wedding Package (Menu, Booking) into one service with an alias, or migrate Slot records. 

**Check:**  seed runs twice with no change; old bookings display unchanged.

### P3.2 Remove category enums
*Trigger:* `RUN STEP P3.2`
 · depends on P3.1 

**Change:**  drop the enum in models/Menu.js , models/Slot.js and models/Booking.js line 55 (missed by the first review). Validate through categoryService.assertValid . Remove EXTRA_CATEGORIES and the alias map in broadcastController.js , and the regex category mapping in createBookingFromWhatsApp . 

**Check:**  no service name in any enum or regex; a booking for a new active service saves; a booking for an inactive service is refused with SERVICE_INACTIVE .

### P3.3 Services page
*Trigger:* `RUN STEP P3.3`
 · depends on P3.1, P2.1 

**Change:**  Catalog → Services : list with icon, colour, kind, active toggle; Add / Edit form (name, icon, colour, kind, slots with overlap check, min/max guests, advance %, child policy, keywords in three languages, media on/off). Deactivate instead of delete. Saving creates an empty menu card for the service. 

**Check:**  overlapping slots refused; editing slots warns that it applies to future dates only.

### P3.4 Slots from the service record
*Trigger:* `RUN STEP P3.4`
 · depends on P3.1 

**Change:**  getCategoryTimeSlots() reads Category.timeSlots , falling back to services/fixedTimeSlots.js constants only during migration. Remove parseConfiguredTimeSlots text parsing and the three-service special case ( Hi-Tea , Dinner , Wedding ). Frontend SlotCalendar.jsx and Dashboard read windows from the API; delete FIXED_SLOT_WINDOWS . 

**Check:**  editing a service's slots changes the slot calendar, booking validation and bot availability with no deploy; past dates keep saved status.

### P3.5 Frontend uses one category source
*Trigger:* `RUN STEP P3.5`
 · depends on P3.1 

**Change:**  hook useCategories() replaces MENU_CATEGORIES , SLOT_CATS , INQ_CATS , BROADCAST_CATEGORIES , BROADCAST_CATEGORY_ALIASES and service names in 11 frontend files ( MenuPage.jsx 38 references, Dashboard.jsx 16, SlotCalendar.jsx 10, config/menuContentDefaults.js , Layout.jsx , App.jsx , Bookings.jsx , Inquiries.jsx , AnalyticsModal.jsx , WeddingBookings.jsx , utils/constants.js ). 

**Check:**  guard finds no service names in the frontend.

### P3.6 Generic menu editor
*Trigger:* `RUN STEP P3.6`
 · depends on P3.5 

**Change:**  one editor for any slot / walkin service: price and price basis, priceNote, sections and items, offers, media (images, PDF, video, voice), child policy, tax. Rooms, Wedding and Corporate keep specialised editors built from shared components. Room check-in/out times come from the Rooms menu ( roomCheckInTime ), not the "15:00" default in createBookingFromWhatsApp . 

**Check:**  a new service gets a working menu editor; the bot reads its price.

### P3.7 Seed behaviour
*Trigger:* `RUN STEP P3.7`
 

**Why:**  seedRoomStaycationMenu overwrites the whole Rooms menu with $set when roomDefaultsVersion is raised; the September 2026 corporate availability seed is obsolete; seeds run on every start. 

**Change:**  seeds only create missing records and never overwrite staff data; move them to npm run seed ; delete the obsolete September seed. 

**Check:**  editing the Rooms menu, raising the version and restarting keeps the edit.

### P3.8 Offers engine
*Trigger:* `RUN STEP P3.8`
 · depends on P3.1, P2.2, P1.4, P5.1 Defects seen on the live Hi-Tea menu (10 Dec 2026) and in code: An offer is only text ( title , discountText , description ). It has no price effect, so the server cannot charge the offer price; bookings store offerApplied as free text typed by the AI. The expired test offer "rwt" (8–23 Oct) is marked Expired in the editor but still appears in the customer preview ("rwt — 4t — 4wt3"). validTo is a date compared with the current instant, so an offer ending "23 Oct" stops at midnight UTC (5 am Lahore) on 23 Oct instead of the end of that day in hotel time. Dates show in US format (10/8/2026). Broadcast offers are typed separately and saved in the browser ("offer models" in localStorage ), not linked to menu offers. No history of who created, changed or ended an offer, and no count of bookings that used it. Expired offers stay in the list forever. Model: Offer { id, categoryId, title, description, media{image, video, voice}, type: percent|fixed_off|fixed_price|free_item|custom_text, value, appliesTo: per_person|per_booking, minGuests, maxRedemptions, perCustomerLimit, startsAt, endsAt (hotel timezone, end inclusive to 23:59:59), days[] and time slots (optional, e.g. weekdays only), status: draft|scheduled|active|ended|disabled, code (optional), createdBy } . Status is computed from the dates; a scheduled job moves offers to ended at endsAt and notifies staff 24 hours before. Page: Offers tab of each service with a timeline (scheduled, active, ended), a calendar strip showing when each offer runs, duplicate offer, end now. Ended offers move to a History list (kept, read-only) with redemptions and revenue. Every change is an Activity event. Pricing: pricing.js (P2.2) applies the active offer the customer asked for or arrived from, checks dates, slot, guests and limits at quote time and again at save time, and shows the breakdown ("Hi-Tea 7 × Rs 2,285, winter offer −15% = …"). A booking stores offerId and the offer snapshot. If the offer ended between quote and confirmation, the bot explains and quotes the normal price. Bot: only active offers of that service are in the Customer Brief and menu context; the preview and bot text never show ended or scheduled offers. Broadcast link: "Broadcast this offer" on an active offer opens Broadcast with the offer's text, media, service audience (P7.8) and an end date. The message carries an offer reference; when the customer replies, the bot knows which offer they came from and can book it while it is active. After endsAt , replies to that broadcast get the template "offer ended" plus current offers. Remove the browser-stored offer models. Text style: offer text uses WhatsApp formatting ( *bold* , _italic_ ) instead of Unicode "math bold" letters (𝐇𝐎𝐓𝐄𝐋), which screen readers, search and the AI read poorly; the editor converts on paste. 

**Check:**  an offer ending today is active until 23:59 hotel time and gone from preview, bot and broadcast at 00:00; a booking made with an active 15% offer is priced by the server with the discount; redemption limit enforced; history shows the offer after it ends with its booking count.

## Phase 4: Bot reliability After this phase the bot replies in the customer's language from the first message to the last, knows every service and everything staff said, and never leaves a customer without a reply.

### P4.1 Conversation language
*Trigger:* `RUN STEP P4.1`
 

**Why:**  language is guessed per message and never stored, so "ok", "7", a date, an emoji, a photo or a voice note flips the reply to English. Seven different detectors exist (backend detectLanguage , wedding customerLanguage , five in n8n) with different word lists; words such as "main", "do", "se" mark English sentences as Roman Urdu. 

**Change:**  Customer.language , languageSource (detected|customer_request|staff), languageUpdatedAt . One service and endpoint POST /api/language/resolve { phone, text, mediaType } . Rules: Urdu script → ur ; two or more strong Roman Urdu words → roman ; a clear English sentence → en ; ambiguous input keeps the stored language; first message ambiguous → Setting.hotel.defaultLanguage ; an explicit request ("English please", "Urdu mein") is sticky; staff can set it in the chat screen. Word lists live in KeywordList (P4.3). n8n: call it once after "Final customer message"; every later node reads language from that node. Delete the five inline detectors. 

**Check:**  a table of 50+ sample messages with expected language passes; a Roman Urdu conversation followed by "ok" stays Roman Urdu.

### P4.2 Message templates
*Trigger:* `RUN STEP P4.2`
 · depends on P4.1 

**Change:**  MessageTemplate { key, channel: whatsapp|crm, texts{en,roman,ur}, placeholders[], active } and renderMessage(key, language, vars) . Missing translation → default language plus TEMPLATE_TRANSLATION_MISSING in Error Log. Page Bot → Message templates with preview per language. Extract every customer-facing string to seed-data/message-templates.json : booking, wedding and corporate controllers, loyalty, reminders, handoff, payment proof, file received, slot offer, follow-up, and the n8n literals ("team will share the payment details" and "team is confirming it" are English-only today; "follow-up could not be saved" is Roman-only; the handoff message is single-language). 

**Check:**  guard finds no Urdu or Roman Urdu in code; every template has three languages; every bot reply goes through renderMessage or the AI.

### P4.3 Keyword lists
*Trigger:* `RUN STEP P4.3`
 

**Change:**  KeywordList { key, purpose, words{en,roman,ur}, active } for handoff, affirm/decline, payment claim, media request, offers, children/guardian, number words, Roman Urdu markers. Page Bot → Keywords . Service keywords stay on Category.aliases . Replace the regex lists in services/handoffDetection.js , services/whatsappMediaIntent.js , weddingController.js ( acceptedQuotation , paymentClaim ) and the n8n code nodes. 

**Check:**  a keyword added in the CRM changes detection within 60 seconds.

### P4.4 Prompt template with placeholders
*Trigger:* `RUN STEP P4.4`
 · depends on P3.1, P2.3 

**Change:**  the stored prompt becomes a template: {{HOTEL_NAME}} , {{ADVANCE_PERCENT}} , {{CURRENCY}} , {{CATEGORIES}} , {{LANGUAGE}} , {{TODAY}} . renderPrompt() fills them in GET /api/settings/agent-prompt/public . Version history stores the template. Replace "Supported categories", "the exact 20% advance" and the hotel name in config/defaultAgentPrompt.json . 

**Check:**  changing advance % or adding a service changes the next bot conversation.

### P4.5 Generic n8n routing and media
*Trigger:* `RUN STEP P4.5`
 · depends on P3.1, P4.3 

**Change:**  replace the markers ***SEND_HITEA_IMAGES*** , DINNER , WEDDING , POOL , ALACARTE and their five code nodes with one marker ***SEND_MEDIA:<category>*** and one node "Send service media" that loads media for any category. Category detection uses GET /api/categories/public aliases; delete the categoryRules arrays in "Check AI reply (safety)" and "Prepare service details with media". Child-policy quoting works for any service with child policy on (today only Hi-Tea and Dinner). 

**Check:**  a new service with photos sends them when asked; no service name in any code node.

### P4.6 Workflow configuration
*Trigger:* `RUN STEP P4.6`
 

**Change:**  n8n environment variables CRM_BASE_URL , WHATSAPP_API_VERSION ; hotel comes from the API key. Remove restaurant-1 and https://api.upsellerai.com from about 30 nodes. Fix the resturantId typo in "Load closed dates". AI model names, memory length and availability days ( gemini-2.5-flash , mistral-small-latest , 50 messages, 14 days; mistral-small in services/reminderAutoReply.js ) move to Bot → AI settings and are read at run time where n8n allows, otherwise from env. 

**Check:**  the workflow JSON contains no URL, hotel id or model name literal.

### P4.7 Customer Brief: one memory
*Trigger:* `RUN STEP P4.7`
 · depends on P5.1 

**Why:**  n8n keeps its own MongoDB memory ( hotel_bot.n8n_chat_histories , 50 messages), separate from CRM chats, so the bot does not see what staff told the customer in human mode. customer-context returns only 20 chats and 8 bookings. 

**Change:**  GET /api/bot/customer-brief?phone= returns: profile (name, language, visits, loyalty, preferences), open bookings and payment state with deadlines, pending reminders, staff notes marked "share with bot", recent conversation (bot and staff), and cautions (refused advance, complaint). The AI agent uses this instead of the separate MongoDB memory. 

**Check:**  a promise written by staff in human mode is visible to the bot on the next customer message.

### P4.8 Never lose or double a message
*Trigger:* `RUN STEP P4.8`
 · depends on P1.5, P1.7 

**Change:**  save every inbound message first (idempotent by WhatsApp messageId ), then run the bot. Outbound messages go through a Bull/Redis outbox with retries; final failure → Error Log + CS alert. Every HTTP node in n8n gets an error branch: holding reply in the customer's language, CS alert, error report. AI failure → Mistral backup → handoff. Booking creation idempotent by a request key. 

**Check:**  replaying the same webhook twice creates one chat and one booking; killing the AI call still sends the holding reply.

### P4.9 Reply language guard
*Trigger:* `RUN STEP P4.9`
 · depends on P4.1 

**Change:**  "Check AI reply (safety)" checks the reply's language against language ; on mismatch it regenerates once, then logs REPLY_LANGUAGE_MISMATCH . Split the 43,000-character safety node into named, tested functions served by the backend ( POST /api/bot/check-reply ). 

**Check:**  tests for each safety rule (false paid claim, false confirmed claim, wrong slot, child policy). AI agents rule. Each AI agent is a named persona with duties. Whatever the bot says or does for a duty, it says and records under the name of the agent who owns that duty. Today agents only control sidebar headings. The bot's name is the agent assigned to the Inquiries page whose role text is exactly "query handling" (a string match in controllers/agentPromptController.js ), otherwise the first such agent, otherwise the hardcoded name Ava . Booking, cancellation, payment and follow-up messages ignore agents. Agent ids are limited by a regex to ava|remy|nova|custom-* , three built-ins cannot be removed, and the live data assigns every page to every agent. Large prompt instructions are written as English strings in that controller. Typing on the page blocks the UI for about 240 ms (browser INP warning).

### P4.10 Agent personas and duties
*Trigger:* `RUN STEP P4.10`
 · depends on P4.2, P4.4, P5.1 

**Change:**  AiAgent { id, name, avatar, roleLabel, duties[], pages[], tone, introLine{en,roman,ur}, active } . Duties are a fixed list in code (logic), each owned by exactly one active agent: Duty Covers conversation General chat, questions, answers to "what is your name" booking Quote, booking saved, confirmation, change, cancellation, no-show payment Payment details, proof received, verified, rejected, deadline reminders follow_up Follow-up and welcome reminders events Wedding and corporate enquiries and quotations broadcast Campaign messages handoff Messages while connecting to a human reporting CRM-only: dashboard and data pages (no customer messages) P4.10 continued: Rules: saving is refused if a duty has no owner or two owners ( AGENT_DUTY_UNASSIGNED , AGENT_DUTY_CONFLICT ). The conversation owner is the bot's name; the hardcoded Ava fallback is removed. Built-in agents become ordinary records (seeded once); any agent can be renamed or removed if its duties move to another agent. Remove the id regex in models/Setting.js . Messages: every MessageTemplate has a duty . renderMessage fills {{AGENT_NAME}} and {{AGENT_ROLE}} from that duty's owner. Example: "Sana" owns booking , so confirmation and cancellation messages come from Sana; "Daniyal" owns conversation , so a customer who asks the bot's name hears Daniyal. AI: prompt placeholders {{AGENT_NAME}} , {{AGENT_ROLE}} for the conversation owner, plus {{AGENT_TEAM}} (every active agent and duty) so the bot can answer "who handles my booking?". Move the hardcoded instruction blocks from agentPromptController.js into the stored prompt template. Hand-over style (hotel setting): single_voice (the conversation agent signs everything) or team_voice (when the duty changes, the new agent introduces itself once with its introLine , e.g. "I'm Sana from bookings"). Default team_voice . History: bot actions in Activity Log and the customer timeline show the agent, e.g. "Sana (AI, booking) confirmed booking #1042". Page Bot → AI agents: card per agent with name, avatar, role label, duty chips (a duty moved to one agent leaves the other), pages, intro line in three languages, and a preview: "Customer asks your name → Daniyal", "Booking confirmed → Sana". Fix the input lag (local state per field, save on Save, no whole-page re-render on each key press). 

**Check:**  renaming the booking owner changes the next confirmation and cancellation messages; a customer asking the bot's name gets the conversation owner in their language; saving with an unowned duty is refused with the error box; typing on the page shows no INP warning over 100 ms. Child policy rule. The bot asks child questions once, in a fixed order, before the quote. The server decides the price; the AI only collects answers. Why the bot is confused today: Child logic lives in four places that can disagree: the AI prompt, the "Check AI reply (safety)" node (278 child references in 43,000 characters, rebuilding quotes by re-reading dates, times and guest counts from the bot's own earlier replies with regex), the "Child policy details missing?" and "Build child-policy follow-up" nodes, and services/childPolicy.js . The workflow learns that child details are missing by matching the backend's English error text ("children under age", "parent or guardian"). Any wording change breaks the flow. The bot can quote and get "confirm" first; the save then fails for missing child count, the bot asks about children, and a new price appears after the customer already agreed. "7 log, 2 bachay" is ambiguous: the backend assumes children are inside the 7; customers often mean 7 adults plus 2 children. Policy supports only free children under one age (default 5 in code); "under 5" does not say whether age 5 is included; there are no paid child bands (e.g. half price for 5–10). Number words are a short hardcoded list (one–ten, ek–das); "dono", "teeno", "aik bacha" are missed. Automatic child quotes work only for Hi-Tea and Dinner.

### P4.11 Booking draft and child policy engine
*Trigger:* `RUN STEP P4.11`
 · depends on P2.2, P3.1, P4.2, P4.3 Policy model on the service: childPolicy { enabled, bands[{ label, minAge, maxAge, priceType: free|percent|fixed, value, maxCount }], requiresGuardian, childrenCountTowardCapacity } . Ages inclusive and shown as text ("0 to 4 years"). Migration maps today's ageLimit / maxFreeChildren to one free band. BookingDraft { customerPhone, category, date, slot, adults, children[{band, count}], guardianAccompanied, extras, status } , one active draft per customer, stored on the server. POST /api/bot/draft/update takes the values the AI extracted; the server validates, parses numbers through KeywordList number_words , and returns nextQuestion (a template key) or quote . Fixed order: service, date, slot, adults, children per band (one question, "0 is fine"), guardian (only when required and children > 0), quote with breakdown, confirmation, save. The quote is produced only when every field is known, so the price never changes after "confirm". Ambiguity: guest count is always collected as adults and children separately. If a reply is unclear ("7 log, 2 bachay"), the bot asks one short confirmation from a template ("7 adults and 2 children, total 9?"). Quote shows the breakdown from the server: "7 adults × Rs 2,285 + 2 children (0–4 years) free = Rs 15,995". Workflow routes on error codes ( CHILD_COUNT_REQUIRED , GUARDIAN_REQUIRED , DRAFT_INCOMPLETE ), never on message text. Delete the child-policy regex code from the safety node and the two child nodes. CRM: child policy edited inside the service (P3.3) with a simulator: enter adults and child ages, see the price the bot will quote. 

**Check:**  a scenario table of at least 30 conversations (no children, children in and out of each band, guardian yes/no, ambiguous counts, Urdu and Roman Urdu number words, customer changes the count after the quote) gives the expected questions and totals; no conversation receives a second, different price after confirming. Workflow rule. n8n only moves messages; all decisions, text and data live in the backend and the CRM. Changing the bot's behaviour never requires opening n8n. Workflow review (108 nodes: 40 HTTP, 16 IF, 14 WhatsApp send, 13 code, 1 switch, 12 notes), beyond items already covered in P0.3, P1.5, P4.1–P4.11: No retries or timeouts: 0 of 40 HTTP nodes retry; only 2 have a timeout; 73 nodes stop the whole run on error, so one slow CRM call leaves the customer with no reply. No error workflow is configured. 73,000 characters of JavaScript in 13 code nodes (43,181 in the safety node alone), untested and invisible to the CRM. Extra prompt text in the workflow: the AI Agent node appends its own "CONVERSATION REASONING" instructions to the CRM prompt, so editing Bot Instructions in the CRM does not control the whole prompt. Duplicated nodes: 4 "Mark as read", 9 "save chat" calls, 14 WhatsApp send nodes, each with its own parameters. Rapid messages: three quick messages ("hi", "hi-tea", "kal 7 log") start three separate AI runs that can answer out of order or contradict each other. Delivery status ignored: the first filter drops WhatsApp status updates (sent, delivered, read, failed), so the CRM never knows a reply failed to deliver. Voice notes are transcribed with no language hint or hotel vocabulary (service names, hall names). Handoff fallback regex inside the Switch node duplicates the CRM handoff rules. The workflow file exists only as an export; nothing records which version runs in production.

### P4.12 Thin, dynamic workflow
*Trigger:* `RUN STEP P4.12`
 · depends on P4.1–P4.11, P4.8, P1.7 Target shape (about 15 nodes): WhatsApp trigger → POST /api/bot/inbound → AI Agent → POST /api/bot/outbound → done. Plus an error workflow and a status-update branch. POST /api/bot/inbound does: save and de-duplicate the message, resolve language, human-mode and handoff checks, media and voice handling, booking draft update, Customer Brief, and returns { action: reply|silent|handoff, aiInput, systemPrompt } . The full system prompt comes from the CRM template (P4.4), including the reasoning rules now hardcoded in the workflow. POST /api/bot/outbound does: safety checks (P4.9), action routing (booking, reminder, media, handoff), template rendering, sending through the outbox, saving chat, marking read, activity events. Returns nothing the workflow has to interpret. Message batching: inbound messages from one customer within a configurable window (default 6 seconds) are merged into one turn; a per-customer lock ensures one AI run at a time, in order. Status branch: WhatsApp status updates go to POST /api/bot/status , which updates message delivery state, broadcast recipients (P7.7) and raises WA_DELIVERY_FAILED . Voice: transcription prompt includes the customer's language and a vocabulary list built from active services, halls and room types. Resilience: every HTTP node uses one credential, 10 s timeout, 2 retries with backoff, and an error output to the error workflow. The error workflow reports to POST /api/errors/report and asks the backend to send the holding reply in the customer's language. All code nodes are deleted; their logic moves to tested backend services. The Switch handoff regex is deleted. Versioning: the workflow JSON lives in the repository under n8n/ ; npm run n8n:deploy imports it through the n8n API to staging or production (owner runs production); the CRM System status page shows the deployed workflow version. 

**Check:**  workflow contains no code node, no URL or id literal, no prompt text; killing the CRM for 15 seconds during a conversation yields retries then a holding reply; three messages sent within 3 seconds produce one ordered reply; a failed delivery appears in the chat as "not delivered" with its code. Workflow hardcoded inventory. Every literal below must be gone from the workflow when P4.12 is done; the CI workflow check (P10.4) fails if any returns. Counted in the uploaded export, sticky notes excluded. Hardcoded in workflow Count Moves to Step CRM URL https://api.upsellerai.com 34 in 33 nodes n8n env CRM_BASE_URL P4.6 Hotel id restaurant-1 35 in 34 nodes from the API key on the backend P0.4, P4.6 graph.facebook.com/v18.0 6 nodes backend whatsappClient (no Graph calls left in n8n) P1.5, P4.12 Service names 32 in 11 nodes Category + aliases via API P3.1, P4.5 Per-service media markers ( SEND_HITEA_IMAGES , …) and handoff marker 11 in 4 nodes one SEND_MEDIA:<category> action parsed by the backend P4.5, P4.12 Urdu script text 214 phrases in 5 nodes MessageTemplate , KeywordList P4.2, P4.3 Roman Urdu words and sentences 185 in 12 nodes MessageTemplate , KeywordList P4.2, P4.3 English customer sentences ("Thank you! Your booking is saved as pending…", "Sorry, that date/time is not available…", 12 in total) 12 MessageTemplate with three languages P4.2 CS alert text ("Customer needs a human agent…") and CS number fallback 1 node MessageTemplate (channel staff ) and Support settings P4.2 Regex rules in code (intent, children, numbers, language, claims) 65 backend services + KeywordList P4.3, P4.9, P4.11 AI model names ( gemini-2.5-flash ×2, mistral-small-latest ) 4 in 3 nodes Bot → AI settings P4.6 Chat memory ( hotel_bot / n8n_chat_histories , 50 messages) 1 node removed; Customer Brief from CRM P4.7 Availability window days=14 1 AI settings P4.6 Advance 20% and ?? 20 9 in 2 nodes getAdvancePercent P2.3 Asia/Karachi date formatting 3 backend formats with hotel timezone P1.4 Emoji in fixed replies 12 in 4 nodes inside templates, editable P4.2 Prompt text appended in the AI Agent node ("CONVERSATION REASONING…") 1 node stored prompt template P4.4, P4.12 Timeouts, retry counts, batching window not set AI settings / env with defaults

### P4.12 P4.13 Install the final prompt
*Trigger:* `RUN STEP P4.13`
 · depends on P4.4, P4.5, P4.10, P4.11, P4.12 

**Change:**  save the template from the section "Final bot prompt template" as seed-data/agent-prompt.md and as the active prompt version. renderPrompt() fills all placeholders ( AGENT_NAME , AGENT_ROLE , HOTEL_NAME , LANGUAGE , TODAY , TIMEZONE , CATEGORIES , CURRENCY , ADVANCE_PERCENT , HANDOVER_STYLE , FOLLOW_UP_DELAY ) and appends the context blocks <customer_brief> , <booking_draft> , <live_menu> , <offers> , <availability> , <closures> , <hotel_info> , <learned_answers> , <agent_team> . JSON output mode on; schema validation and one retry in /api/bot/outbound ; actions executed by the backend. Bot Instructions page shows the template, a placeholder legend, a live preview filled for a chosen customer, and version history with diff and restore. 

**Check:**  a scripted test suite (language table, child-policy table, 20 manipulation and edge cases, cancellations, changes, broadcast-offer replies) passes on staging; no reply contains a price not produced by the server; invalid JSON rate under 1% over 200 test turns.

## Phase 5: History, activity log and customer timeline Every change in the CRM and every bot action is recorded once, kept forever, and shown per customer. Run P5.1 before P4.7.

### P5.1 Activity events
*Trigger:* `RUN STEP P5.1`
 

**Why:**  only WeddingBooking.stageHistory and prompt history exist. Nobody can see who confirmed, cancelled or edited a standard booking, or what a price was before. 

**Change:**  append-only ActivityEvent { restaurantId, at, actor{type: staff|bot|system|customer, id, name}, entity{type, id}, customerPhone, action, before, after, reason, refId } , indexed by entity, customer and date. Helper recordActivity() called from a Mongoose plugin on Booking, WeddingBooking, Menu, Category, Slot, Setting, PaymentAccount, MessageTemplate, KeywordList, Admin. Sensitive fields stored masked. 

**Check:**  changing a booking's amount stores before and after; no API deletes events.

### P5.2 Customer record and notes
*Trigger:* `RUN STEP P5.2`
 

**Change:**  Customer gains language (P4.1), preferences (diet, children, favourite service, preferred hall), tags , doNotContact , marketingConsent { value, at, source } . CustomerNote { text, visibility: staff|bot, author, at } . Bot can update preferences through an endpoint; staff through the profile. 

**Check:**  a note marked "bot" appears in the Customer Brief; a "staff" note does not.

### P5.3 Customer Timeline
*Trigger:* `RUN STEP P5.3`
 · depends on P5.1, P5.2 

**Change:**  customer profile page shows one timeline: messages, inquiries, quotes, bookings, payments, staff notes, handoffs, reminders, broadcasts, visits, errors; filters by type; links to each record. 

**Check:**  a customer with a booking, a payment and a handoff shows all three in order.

### P5.4 Booking history panel and status completeness
*Trigger:* `RUN STEP P5.4`
 · depends on P5.1 

**Change:**  booking detail shows its event history. Add cancelledBy , cancellationReason (from a configurable reason list), statusChangedAt . Validate free-text cancellation (the live data has reason "d"). 

**Check:**  cancel requires a reason from the list or text of at least 5 characters.

### P5.5 Reports from history
*Trigger:* `RUN STEP P5.5`
 · depends on P5.1, P6.1 

**Change:**  reports page with: bookings by source (bot / staff / phone) per month; quotes without booking; payments verified per staff member; handoff reasons ranked; bot error rate per day. Export to CSV. 

**Check:**  report totals match the dashboard metric endpoint for the same filters.

## Phase 6: Dashboard metrics and filters The same number appears everywhere it is shown, every number has a written definition, and every filter applies to every card. The live dashboard currently disagrees with itself (checked 10 Dec 2026): Shown What the code counts Problem Header "35 bookings · Last 30 days" bookings.length , all standard bookings Labelled 30 days, no date filter applied Overall "41 total bookings" standard + wedding/corporate Other pages exclude events Performance "20 bookings" event date ( bookingDate ) in last 30 days Future-dated and event bookings excluded Customers page and sidebar badge "35" standard bookings only Different basis from overall "Today's bookings 0" event date today Label reads as "created today" Cancel rate "▲1400%" % change from a near-zero base Not meaningful

### P6.1 Metric catalogue and endpoint
*Trigger:* `RUN STEP P6.1`
 · depends on P1.4 

**Change:**  metrics/catalog.js : each metric has a code ( bookings.created , bookings.scheduled , revenue.confirmed , cancel_rate , conversion_rate , chats.inbound , …), definition text, date field, included statuses and sources. GET /api/dashboard/metrics?from&to&dateBasis=created|event&services[]&status[]&source[]&compare=previous computed in MongoDB aggregation in the hotel timezone; returns values, previous values and definitions. Standard and event bookings are both included and can be filtered. 

**Check:**  a fixture dataset with known answers; reconciliation test: dashboard total = Bookings page total = sum of status tabs.

### P6.2 Dashboard on the endpoint
*Trigger:* `RUN STEP P6.2`
 · depends on P6.1, P8.2 

**Change:**  Dashboard.jsx (2,362 lines) stops downloading all chats and bookings and stops computing in the browser. Split into components: FilterBar , StatCard , TrendChart , StatusBreakdown , InquiryPanel , SlotTable . Card labels come from the active filter. Each card has an info icon showing its definition. 

**Check:**  no card label contains a hardcoded period; changing the filter updates every card.

### P6.3 Filter bar
*Trigger:* `RUN STEP P6.3`
 · depends on P6.2 

**Change:**  period (today, 7 days, 30 days, this month, custom) in hotel time; date basis switch ("booked on" / "event on"); services from useCategories() including wedding and corporate; all 7 statuses; source (bot, staff, phone). Filters persist in the URL. 

**Check:**  a copied URL opens the same view for another user.

### P6.4 Comparisons
*Trigger:* `RUN STEP P6.4`
 · depends on P6.1 

**Change:**  when the previous value is under a minimum (configurable, default 5) show the absolute change ("+3, previous 0") instead of a percentage; each card names the comparison period. 

**Check:**  cancel rate from 0 to 3 shows "+3", not a percentage.

### P6.5 Same numbers on every page
*Trigger:* `RUN STEP P6.5`
 · depends on P6.1 

**Change:**  Customers page, sidebar badges and Bookings page use the metric endpoint or the same queries. Bookings page adds the missing "Checked in" and "No-show" tabs. 

**Check:**  reconciliation test covers Customers and sidebar.

## Phase 7: Broadcast Campaigns run on the server, every failed recipient shows its reason in the error box, and staff can resend to the failed ones. Today the backend collects per-recipient errors but the page shows only "x sent · y failed", with raw Meta text. Scheduled jobs live in each browser's localStorage and run on setInterval , so they are missed when the tab closes and other staff cannot see them. The whole campaign runs inside one HTTP request.

### P7.1 WhatsApp error mapping
*Trigger:* `RUN STEP P7.1`
 · depends on P1.5, P1.6 

**Change:**  in whatsappClient , map Meta codes to catalogue codes with an action: Meta code Catalogue code Action shown to staff 131047 WA_OUTSIDE_24H Send with an approved template 131026 WA_UNDELIVERABLE Check the number or remove it 130429, 131056 WA_RATE_LIMIT Retried automatically 190 WA_TOKEN_EXPIRED Admin renews the WhatsApp token 132000 WA_TEMPLATE_PARAMS Fix template fields other WA_SEND_FAILED + refId Send the reference to the developer P7.1 check: unit tests for each mapping above.

### P7.2 Server-side campaigns and jobs
*Trigger:* `RUN STEP P7.2`
 · depends on P4.8 

**Change:**  BroadcastCampaign { audience, message, media, template, schedule, repeat, status, counts, createdBy } and BroadcastRecipient { campaignId, phone, status, errorCode, attempts, sentAt } . Bull queue sends in batches at a configured rate; scheduled and repeating campaigns run on the server. Remove the localStorage jobs and the setInterval runner. Respect doNotContact and marketingConsent (P5.2). 

**Check:**  closing the browser does not stop a scheduled campaign; all staff see the same job list.

### P7.3 Live progress and result box
*Trigger:* `RUN STEP P7.3`
 · depends on P7.2, P1.6 

**Change:**  progress over the socket ("120/300 sent · 4 failed"). Result in the dynamic error box: summary, failed recipients grouped by error code with names and numbers, actions per group (resend failed, send as template, export list). If all fail for one reason (e.g. expired token), one red box with that reason. 

**Check:**  a test campaign with mixed failures shows correct groups and "resend failed" sends only to them.

### P7.4 Campaign history
*Trigger:* `RUN STEP P7.4`
 · depends on P7.2, P5.1 

**Change:**  campaign list with results per run; failures also appear in Error Log and the customer timeline; dashboard bell notification when a job fails. 

**Check:**  a failed scheduled run creates one notification and one Error Log entry per code.

### P7.5 Clean the page
*Trigger:* `RUN STEP P7.5`
 · depends on P3.5 

**Change:**  delete the ~150 commented-out lines of the old page in BroadcastPage.jsx ; audiences come from Category.aliases through the backend; remove deriveMenuLeads from the Dashboard. 

**Check:**  one audience definition, used by both Broadcast and Dashboard. Partial delivery rule. A campaign or reminder is made of independent parts (text, image, video, document). One part failing never stops the other parts, and one recipient failing never stops the campaign. Today the opposite happens: broadcastController.js refuses the whole image campaign if any recipient is outside the 24-hour window, sends image and text as one message (an image failure loses the text too), drops the image for out-of-window recipients, and supports one text-only template whose name and language come from .env ( WHATSAPP_REMINDER_TEMPLATE_NAME , WHATSAPP_REMINDER_TEMPLATE_LANGUAGE ). There is no video or document support.

### P7.6 Template library
*Trigger:* `RUN STEP P7.6`
 · depends on P1.5, P2.1 

**Change:**  WhatsAppTemplate { name, metaId, category: marketing|utility, language: en|ur, headerType: none|text|image|video|document, bodyParams[], buttons[], status: approved|pending|rejected|paused, purpose[]: broadcast|reminder|follow_up|payment, lastSyncedAt } . Sync from Meta ( GET /{WABA_ID}/message_templates , WHATSAPP_BUSINESS_ACCOUNT_ID in .env ) on demand and daily. Page Bot → WhatsApp templates : list with status badge, preview, parameter mapping (e.g. {{1}} = customer name, {{2}} = offer text), and default template per purpose, type and language. Remove the two .env template variables; reminders and follow-ups pick their template from this library by purpose and the customer's language. 

**Check:**  a template paused or rejected in Meta shows that status after sync and is not offered for new campaigns.

### P7.7 Independent parts with fallback
*Trigger:* `RUN STEP P7.7`
 · depends on P7.6, P7.2 

**Change:**  each recipient gets a delivery plan of parts. Each part has its own status, error code and retry. Order per part: Inside 24 hours: free-form media (image, video or document), then text as a separate message. Outside 24 hours: the approved media-header template for that part. Media template missing, not approved or failed: the approved text template, so the words still arrive, and the media part is marked skipped or failed with its code. Text template also fails: the recipient is marked failed with the code; the campaign continues. Pre-flight check before sending (warns, never blocks the whole campaign): template approved and matches the language; media URL reachable over HTTPS; type and size within WhatsApp limits (limits stored in settings, not code). Recipients a part cannot reach are listed in advance with the reason. Result box (P7.3) shows per part: "Text: 298 sent, 2 failed · Image: 240 sent, 58 fell back to text template, 2 failed", grouped by code, with "resend failed parts only". Same rule for follow-up reminders and payment reminders: a failed media part never cancels the text. 

**Check:**  test campaign with a deliberately rejected image template sends the text to everyone and reports the image failure; a broken video URL does not stop text or image parts; resend sends only the failed parts.

### P7.8 Menu Leads and audiences
*Trigger:* `RUN STEP P7.8`
 · depends on P3.1, P5.2, P7.5, P8.8, P9.2 Defects seen on the live Menu Leads tab (10 Dec 2026): Groups are hardcoded: the 9 menu names plus "Wedding Halls", "Corporate Halls" and "Board Rooms" (from EXTRA_CATEGORIES in broadcastController.js and BROADCAST_CATEGORIES in Dashboard.jsx ), not the hotel's active services. Invalid phone numbers are kept and exported: 0304044555555 (13 digits), 034365656555 (12 digits). normalizePhone accepts any 10–15 digits, and utils/phone.js matches customers by the last 10 digits, so two different numbers can be treated as one customer. Name and number run together in the list ("Daniyal alid0304044555555"); test names ("hfhtfutd") sit beside real customers. "Sorted by most questions" but every row says "Matched from a saved booking" and no question count is shown; people who already booked are mixed with people who only asked. Each group exports separately in the browser; there is no single export of all groups and no export of a chosen subset. Phone standard: every stored number in E.164 ( +923001234567 ), validated with libphonenumber-js and the hotel's default country; invalid numbers saved with phoneValid: false and shown in a "Fix numbers" list instead of audiences. Matching by the full normalised number, not the last 10 digits. One-time migration normalises existing customers, chats and bookings and reports the ones it cannot fix. Groups: one per active service from useCategories() (wedding and corporate halls come from those services' records, not an extra list). Inactive services hidden unless "show inactive" is on. Each row: name, phone (formatted +92 300 1234567 ), stage badge (asked only / quoted / booked / visited), questions count, last contact date, language, consent status. Filters: service, stage, last contact range, language, consent, exclude test contacts (a test tag from P5.2). Export (through P8.8), three ways: All groups in one file: Excel with one sheet per service plus an "All" sheet de-duplicated by phone, with a column listing every service the person matched. One group: the Export button on that service's card. Selected rows: tick rows or use filters, then "Export selected". Columns: Name, Phone (E.164, as text so Excel does not drop the leading + ), Phone (display), Service(s), Stage, Questions, Last contact, Language, Consent. Option "WhatsApp-ready CSV" with only phone and name. Use as a broadcast audience directly ("Send broadcast to these") with the same filters. 

**Check:**  only active services appear; invalid numbers never appear in exports or audiences; the "All" sheet has each phone once; a 13-digit number is listed under "Fix numbers".

## Phase 8: Page improvements , responsive layout and routing Every page keeps its current design, is tidied onto one token set , works from 360 px phones to wide desktops, and has its own URL. Today: 1,273 inline style={{…}} objects, 2,082 hex colours (721 distinct), 111 fixed pixel widths, 15 different breakpoints, 28 page files, 20 sidebar items, and no URL routing (all pages share one URL although react-router-dom is installed). Proposed navigation, only with owner approval in P8.1 (Rule 12). Until approved, the current sidebar items stay as they are, with the P8.7 fixes (badges, icons, scrolling, responsive) applied to them. New navigation (20 items become 7 groups): Group Pages Merged Overview Dashboard, Revenue, Reports Inbox WhatsApp chats, Inquiries, Follow-ups Human agent requests become an Inbox filter; welcome follow-ups and reminders merge Bookings All bookings (Standard, Wedding, Corporate tabs), Payment review, Calendar Three booking pages become one; slot, room and hall calendars become one Customers Customers, Timeline, Broadcast "Customer details (declined)" becomes a filter Catalog Services, Menus and packages, Rooms, Halls Child policy moves into each service Bot Instructions, AI agents, AI settings, Keywords, Message templates, Handoff rules Support workflow moves here Settings Hotel, Payment accounts, Payment policy, Staff and roles, Activity log, Error log, System status Design rule: keep the current design, improve the pages and make them responsive . Staff already know the current screens. The redesign keeps the look and the working layouts, and fixes consistency, spacing, responsiveness and bugs. A screen may change only where this list allows. Keep as it is (the familiar 60%) Refresh (the 40%) Dark green sidebar with gold accents, light page background, white cards with soft rounded corners, Inter font One token set extracted from the current colours (721 hex values become about 30 tokens that look the same); consistent spacing, radius, shadows and font sizes Hotel logo and name at the top of the sidebar; agent cards with avatars Sidebar grouping, badges and icons (P8.7); emoji replaced by matching line icons Dashboard layout: KPI cards on top, charts below, tabs (Overview, Inquiries, Slots, Menu Leads) Correct numbers and filters (Phase 6); cards stack on mobile Menus and packages: one page per service with tabs Menu details, Photos and files, Offers, Loyalty, and the live WhatsApp customer preview on the right Generic editor for new services (P3.6), offer timeline and history (P3.8); preview below the form on mobile Availability calendar: month grid per service, Available / Limited / Full colours, slot list per day Services from the Category list; one calendar for slots, rooms and halls with a switcher; tap-friendly on phones Bookings: stat cards, status tabs, category chips, search and filters, booking rows with action buttons Missing status tabs, one page for standard / wedding / corporate (tabs), rows become cards on mobile, export menu (P8.8) Add / edit forms and "Save" buttons in the same places Shared form components, inline validation, error box (P1.6) Broadcast composer with live preview Template picker, parts with fallback (P7.6, P7.7), results box Changes beyond this table need the owner's approval in P8.1. New pages (Services, Payment Accounts, Message templates, Keywords, AI settings, Error Log, Activity Log, Notifications, System status) are built in the same look so they feel like part of today's CRM. Screenshot comparison before and after each page (P8.4) is attached to its commit so the owner can confirm the page still feels familiar. The token set is built on the variables that already exist in styles/design-system.css ( --crm-page , --crm-surface , --crm-primary , --crm-success , … and its three themes: light, dark, cream). Their values stay the same; the 2,082 inline hex colours in pages are replaced by these variables, so screens look unchanged. Responsive is the main improvement on every existing page: no horizontal scrolling at 360 px; tables become cards; forms one column on phones; the menu preview moves below the form; calendar days large enough to tap; sticky action buttons at the bottom on mobile; dialogs open as bottom sheets on phones.

### P8.1 Design direction approval
*Trigger:* `RUN STEP P8.1`
 

**Change:**  style board extracted from the current CRM look (same colours, font and card style, tidied into tokens) and five key screens refreshed under the 60% rule, on desktop and mobile: Dashboard, Bookings, Inbox, Services, Payment Accounts. Owner approves before P8.2. 

**Check:**  owner sign-off recorded in this document.

### P8.2 Design tokens and components
*Trigger:* `RUN STEP P8.2`
 · depends on P8.1 

**Change:**  styles/tokens.css (about 30 colour tokens, type scale, spacing, radius, shadow, light and dark). Brand colour and logo from useHotel() . Components: Button , IconButton , Card , StatCard , DataTable (sorting, column picker, row-to-card on mobile, virtual scroll), FilterBar , Modal (sheet on mobile), ConfirmDialog , ErrorBox , Toast , EmptyState , Skeleton , PageHeader , FormField , Tabs , Badge . Lint rule blocks new inline styles, hex colours and fixed widths. 

**Check:**  component tests; guard passes.

### P8.3 App shell and routing
*Trigger:* `RUN STEP P8.3`
 · depends on P8.2 

**Change:**  routes such as /bookings , /bookings/:id , /customers/:phone , /settings/payment-accounts ; filters in the query string; browser back and refresh work. Breakpoints: sm < 640, md 640–1023, lg 1024–1439, xl ≥ 1440, mobile first. Mobile: bottom bar (5 main pages) + "More" drawer; tablet: icon sidebar; desktop: full collapsible sidebar. Global search Ctrl+K (customer, phone, booking). 

**Check:**  every page reachable by URL; deep links work after refresh.

### P8.4 Improve pages, one per step
*Trigger:* `RUN STEP P8.4`
.<page> Pages in order: dashboard , bookings , inbox , customers , services , menus , calendar , payment-review , broadcast , bot , settings , reports , login . Each page: page header, filter bar, content, loading skeleton, empty state, error box, success toast; tables become cards on mobile; 44 px touch targets; keyboard reachable; bulk actions where lists allow (confirm, export). Check per page: screenshots at 360, 768, 1024 and 1440 px with no horizontal overflow; accessibility check passes (contrast, labels — most sidebar buttons have no accessible name today).

### P8.5 Installable app and notifications
*Trigger:* `RUN STEP P8.5`
 · depends on P8.3 

**Change:**  PWA manifest and service worker; push notifications for new booking, payment proof and handoff (staff opt in). 

**Check:**  CRM installs on Android and iOS home screen; a test booking sends a push.

### P8.6 Fix the WhatsApp Chats page
*Trigger:* `RUN STEP P8.6`
 (can run early) 

**Why:**  opening "WhatsApp Chats" from the sidebar shows "Loading…" forever (seen live on 10 Dec 2026). ChatHistory.jsx starts with loading = true and returns early when no customer is selected, so loading never ends. 

**Change:**  the page becomes the Inbox list (conversations, unread counts, filters, search); selecting one opens the chat; /chats is paginated (it currently returns every chat with no limit). 

**Check:**  opening the page from the sidebar shows the list within 2 seconds.

### P8.7 Sidebar rebuild
*Trigger:* `RUN STEP P8.7`
 · depends on P8.2, P8.3, P3.5, P4.10 Defects found in components/Layout.jsx (591 lines): "WhatsApp Chats 99+" counts every chat message ever loaded ( messages.length ), not unread conversations. "All Bookings 35" shows the total number of bookings, not bookings needing action. The payment-screenshot count only goes up, only in that browser, and resets on reload. Availability Calendar and Menus & Packages sub-menus list service names hardcoded in the file, plus a MENU_CATEGORY_LABELS map. The AI Agents group repeats every assigned page under every agent (with all pages assigned, 11 pages appear 4 times). A custom mouse-wheel handler calls preventDefault and moves scrollTop by hand: trackpad momentum is lost and the scroll position jumps on navigation. Mobile collapse uses its own 760 px breakpoint and reads window.innerWidth in several places. Emoji icons render differently on Windows, Android and iOS; most buttons have no accessible name. The active item comes from in-memory state, not the URL, so refresh loses it. Long or unclear labels: "Customer Details (Declined)", "Today's Welcome Follow-ups". 

**Change:**  the 7-group navigation from this phase, built from a config array plus useCategories() for service sub-items and role permissions (P2.1) to hide pages a role cannot open. Badges show work waiting, from one endpoint GET /api/nav/badges , pushed live over the socket: unread conversations, open handoff requests, payment proofs awaiting review, bookings pending today, failed broadcasts. Badges have accessible text ("3 unread conversations"). Agents appear as small avatars beside the pages they own, not as duplicate folders. Lucide icons (already installed) replace emoji. Native scrolling; active item from the router; scroll position kept. Collapsed rail with tooltips on desktop, icon rail on tablet, bottom bar plus drawer on mobile (P8.3). Footer: staff name, role, hotel switcher placeholder, sign out, app version, system status dot (P10.5). Search and Ctrl+K at the top. 

**Check:**  badge numbers match their pages; refreshing keeps the active item; screen reader names every item and badge; no hardcoded service name in the file; no wheel handler; sidebar renders in under 16 ms per update (React profiler).

### P8.8 Export system for every page
*Trigger:* `RUN STEP P8.8`
 · depends on P2.1, P5.1, P6.1, P8.2 Today: 8 pages build CSV files in the browser, each with its own code ( AnalyticsModal , Bookings , ChatHistory , Customers , Dashboard , Inquiries , Reminderspage , RevenueHistory ). Only Revenue History adds the UTF-8 marker, so Urdu names and messages show as garbage in Excel from the other 7. Two exports do not escape quotes or commas. None protects against formula injection (a customer name starting with = runs as a formula in Excel). Exports contain only what the browser loaded, not the full filtered data. Raw ISO dates and unformatted numbers. Many pages have no export. 

**Change:**  one backend export service, POST /api/exports { page, filters, columns, format } , using the same queries as the page (P6.1), so the file always matches the screen. Formats: Excel (.xlsx) , the default: title row with hotel name and logo, applied filters and export time; bold frozen header; auto column widths; dates and times in the hotel timezone; amounts as numbers with currency format; totals row; status cells coloured; Excel filters on; a second sheet "Filters" listing everything applied. Library: exceljs . CSV : UTF-8 with marker, every field quoted, formula-injection safe ( = , + , - , @ prefixed). PDF : branded layout for reports, booking confirmation, wedding and corporate quotations and payment receipts; Urdu text with an Urdu font (Noto Nastaliq Urdu). Library: headless Chromium or pdfmake . Every list page gets one Export menu (Excel, CSV, PDF where it makes sense). Staff choose columns and can save a column set per page. File name: <Hotel>_<Page>_<from>_to_<to>.xlsx . Large exports (over 5,000 rows, configurable) run in the background queue; the bell notifies when the file is ready; links expire after 24 hours. Permissions: export is a permission per page (P2.1); phone numbers and payment details masked unless the role allows; every export recorded in Activity Log (who, page, filters, row count). Delete the 8 browser CSV builders. 

**Check:**  an export of 10,000 bookings opens in Excel with correct Urdu text, dates and totals that match the page; a name =HYPERLINK(...) exports as text; a manager without the permission sees no Export button and gets 403 from the API.

### P8.9 Notification and sound settings
*Trigger:* `RUN STEP P8.9`
 · depends on P2.1, P5.1, P8.5, P8.7 Today: one sound exists, playAlertSound() in services/handoffService.js , used only for human-agent requests. Tones (660/880 Hz) and volume (0.25) are fixed in code; a new audio context is created each time, so browsers that block audio until the user clicks stay silent with no warning. Other events (new booking, cancellation, payment proof, …) make no sound. DashboardNotification has 10 types in a fixed enum. Event catalogue (code list, in code because it is logic; labels and texts in templates): Event Default Human agent requested Sound, repeat until acknowledged, push New booking received Sound, push Booking cancelled Sound, push Booking changed (date, guests, amount) Sound Payment proof received Sound, push Payment verified or rejected Bell only Payment deadline in 2 hours / passed Sound Customer declined the advance Sound Customer frustrated Sound, push Bot needs information it does not have Sound New wedding or corporate enquiry, quotation accepted Sound, push Reminder due / no-show detected Bell only Broadcast finished / failed Bell / sound Offer ends in 24 hours Bell only Critical system error (WhatsApp token, n8n down, queue stuck) Sound, repeat, push, WhatsApp to admins Normal customer message Off (bell badge only) P8.9 continued: Settings → Notifications , two levels. Admin sets defaults per role; each staff member can adjust for themselves within what the admin allows (critical events cannot be muted). Per event: on/off; in-app bell; sound on/off; sound choice from a small library (chime, bell, alert, urgent) or an uploaded file; volume 0–100; repeat every N seconds until acknowledged; desktop notification; mobile push; WhatsApp to staff; only for items assigned to me or my agent duties (P4.10). Global: master volume, "Do not disturb" and quiet hours (critical still rings), a test button per sound, and a banner "Click to enable sound" when the browser has blocked audio. Notification centre: list with unread / acknowledged, who acknowledged and when, filters by event; clicking opens the record. Escalation: an unacknowledged human-agent request or critical error after N minutes (setting) goes to the next role (e.g. WhatsApp to the manager). Code: replace the DashboardNotification type enum with the event catalogue; the backend emits each event once (from the Activity Log hooks) and the client decides sound and display from settings; one audio context reused for the session. 

**Check:**  a cancelled booking plays the chosen sound at the chosen volume; a normal customer message plays nothing; muting an event for one staff member does not mute it for others; a human-agent request repeats until acknowledged and escalates after the set minutes.

## Phase 9: Cleanup of duplicates and dead code Most duplicates disappear inside the phases above. This phase removes what is left and confirms nothing is duplicated.

### P9.1 Delete dead files
*Trigger:* `RUN STEP P9.1`
 Files: tatus (accidental git status output), SOCKET_TEST.js and SOCKET_DEBUG.md (empty), the debug import logs in routes/chatRoutes.js , commented-out code blocks across the frontend. 

**Check:**  build and tests pass.

### P9.2 Shared helpers
*Trigger:* `RUN STEP P9.2`
 

**Change:**  one utils/phone.js ( normalizePhone , digitsOnly , phoneLookupValues , matchPhone ) replacing copies in bookingController , broadcastController , loyaltyController and chatController ; one frontend utils/format.js ( formatDate , formatMoney ) replacing 5 formatDate copies and fmtRs ; INTENTS from the backend instead of Dashboard.jsx and Inquiries.jsx . 

**Check:**  a duplicate-function scan finds no second definition.

### P9.3 Split large files
*Trigger:* `RUN STEP P9.3`
 

**Change:**  bookingController.js , weddingController.js , corporateController.js split into routes → controller → service layers; MenuPage.jsx (1,050 lines) into the editor components from P3.6. 

**Check:**  no source file over 600 lines; no function over 80 lines (lint rule).

### P9.4 Dependency and docs refresh
*Trigger:* `RUN STEP P9.4`
 

**Change:**  remove unused packages ( ws if unused, frontend server packages), update API_FOR_N8N.md , BACKEND_ENV_SETUP.md , DEPLOYMENT_ARCHITECTURE.md and n8n-workflows/N8N_CREDENTIALS.md (it still names an old workflow file restaurant-whatsapp-ai-bot.json ). 

**Check:**  npm ls shows no unused direct dependency; docs match the code. Duplication register. A copy-paste scan (jscpd, blocks of 8+ lines) finds little: backend 37 duplicated lines of 10,584 (0.3%), frontend 231 of 23,488 (1.0%), largest AgentRequests.jsx ↔ Reminderspage.jsx (116 lines). The real duplication is the same rule or list written differently in many places, which a copy scan cannot see. Every item below has exactly one owner step; after it, one source remains and the others are deleted. Duplicated thing Copies today Single source after Step Service list Menu enum, Slot enum, Booking enum, broadcast extras, 11 frontend files, 4 workflow nodes, prompt Category + useCategories() P3.1–P3.5 Service keywords 2 workflow code nodes, booking regex, broadcast aliases, Dashboard INQ_CATS Category.aliases P4.3, P4.5 Language detection 7 (backend 2, workflow 5) language service P4.1 Customer messages controllers, services, workflow (en / roman / ur copies) MessageTemplate P4.2 WhatsApp sending 19 calls in 8 files + 14 workflow send nodes, sendWhatsAppText twice whatsappClient + outbox P1.5, P4.8 Bot key check 22 inline checks + requireN8nKey botAuth middleware P0.2 Allowed origins allowedOrigins.js , socket.js env P0.5 Bank details readers booking and wedding controllers paymentAccountService P2.5 Advance fallback 19 ?? 20 + workflow literal + disabled-category 20% getAdvancePercent P2.3 Slot windows fixedTimeSlots.js , Dashboard FIXED_SLOT_WINDOWS , menu text Category.timeSlots P3.4 Child policy logic prompt, safety node, 2 workflow nodes, backend draft engine P4.11 Bot memory n8n MongoDB memory + CRM chats Customer Brief P4.7 Prompt text JSON prompt, controller strings, AI node text stored template P4.13 Phone helpers utils/phone.js , booking, broadcast, loyalty, chat controllers utils/phone.js (E.164) P7.8, P9.2 Date and money formatting 5 formatDate , fmtRs , server formatters hotelConfig + utils/format.js P1.4, P9.2 INTENTS list Dashboard, Inquiries backend P9.2
