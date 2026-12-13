# Feature inventory

Every screen and job in the CRM, what it does, and the files behind it (step P1.0).
Written so a new person can find the code for anything a user can see.
Checked against the code on 11 December 2026.

## How the parts fit together

| Part | What it is | Where |
| --- | --- | --- |
| Frontend | React (Vite) CRM for staff | `hotel_crm_frontend-main/src` |
| Backend | Express + MongoDB API | `crm-backend-main` |
| Bot | one n8n workflow that only moves messages | `crm-backend-main/n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json` |
| Decisions | all prices, texts and rules | backend services, never n8n |

## Screens

| Screen | What staff do there | Frontend | Backend |
| --- | --- | --- | --- |
| Dashboard | Numbers for the chosen period, today's bookings, slots, inquiries, notifications | `pages/Dashboard.jsx` | `controllers/dashboardController.js`, `metrics/catalog.js` |
| Bookings | Every standard booking, status changes, cancel with a reason, payment proof | `pages/Bookings.jsx`, `components/ProofCheckPanel.jsx` | `controllers/bookingController.js`, `services/bookingCancellation.js`, `services/paymentProofService.js` |
| Wedding / Corporate bookings | Event enquiries by stage, quotations, agreements | `pages/WeddingBookings.jsx`, `pages/CorporateBookings.jsx` | `controllers/weddingController.js`, `controllers/corporateController.js` |
| Customers | Customer list, profile, notes, timeline | `pages/Customers.jsx`, `pages/CustomerProfilePage.jsx`, `components/CustomerTimeline.jsx` | `controllers/customerController.js`, `controllers/customerProfileController.js`, `services/customerTimeline.js` |
| WhatsApp chats | Conversation list (search, needs-reply filter, pages); open one to read it, take over in human mode, send text and media | `pages/ChatInbox.jsx`, `pages/ChatHistory.jsx` | `controllers/chatController.js`, `services/chatConversations.js`, `routes/agentReply.js`, `controllers/Humanmodecontroller.js` |
| Agent requests | Customers waiting for a person, escalation | `pages/AgentRequests.jsx` | `controllers/agentRequestController.js`, `services/supportAutomationService.js` |
| Reminders | Follow-ups the bot promised, reschedule, delete | `pages/Reminderspage.jsx` | `controllers/reminderController.js`, `services/reminderAutoReply.js` |
| Inquiries | Questions the bot could not answer, CS answers that the bot may reuse | `pages/Inquiries.jsx` | `controllers/inquiryLearningController.js` |
| Broadcast | Send an offer to an audience, schedule it, see results and resend failures | `pages/BroadcastPage.jsx`, `components/BroadcastResult.jsx`, `components/BroadcastHistory.jsx` | `controllers/broadcastCampaignController.js`, `services/broadcastCampaignService.js`, `services/broadcastWorker.js` |
| WhatsApp templates | Read Meta's templates, say what each is for, pick the default per purpose | `pages/WhatsAppTemplates.jsx` | `routes/whatsappTemplateRoutes.js`, `controllers/broadcastCampaignController.js`, `services/whatsappTemplates.js` |
| Menus and packages | Prices, items, media, child policy, offers | `pages/MenuPage.jsx`, `pages/RoomMenuPage.jsx` | `controllers/menuController.js`, `services/offers.js`, `services/childPricing.js` |
| Availability | Day and slot availability, wedding halls, rooms | `pages/SlotCalendar.jsx`, `pages/RoomCalendar.jsx`, `pages/WeddingHalls.jsx` | `controllers/slotController.js`, `services/availabilityService.js`, `services/roomAvailabilityService.js` |
| Services | The service list itself: names, aliases, kind, active | `pages/Services.jsx` | `controllers/categoryController.js`, `services/categoryService.js` |
| Bot instructions | The AI prompt, placeholders, live preview, version history | `pages/AIAgentPromptPage.jsx` | `controllers/agentPromptController.js`, `services/promptTemplate.js`, `services/promptContext.js` |
| Bot messages and words | Every customer-facing sentence in three languages, word lists | `pages/BotTexts.jsx` | `controllers/botTextController.js`, `services/messageTemplates.js`, `services/keywordService.js` |
| Manage AI agents | Agent names, duties, intro lines, pages | `pages/AgentManagement.jsx` | `controllers/aiAgentSettingsController.js`, `services/agentTeam.js`, `services/agentVoice.js` |
| Hotel setup | Hotel name, time zone, currency, payment accounts, booking policy, closures | `pages/HotelInformation.jsx`, `pages/PaymentAccounts.jsx`, `pages/SupportSettings.jsx` | `controllers/hotelInfoController.js`, `routes/settingRoutes.js`, `services/hotelConfig.js`, `services/paymentAccountService.js` |
| Staff and roles | Admin accounts and what each role may open | `pages/StaffRoles.jsx` | `controllers/adminController.js`, `config/permissions.js`, `middleware/requirePermission.js` |
| Reports | Bookings by source, quotes without booking, payments per staff member, handoff reasons | `pages/Reports.jsx` | `controllers/reportController.js`, `services/reports.js` |
| Error log | What went wrong, with a reference staff can quote | `pages/ErrorLog.jsx` | `services/errorEvents.js`, `errors/catalog.js` |
| System status | Database, customer messages, bot replies, errors, WhatsApp token, reminder queue (admin only) | `pages/SystemStatus.jsx` | `routes/systemRoutes.js`, `services/systemStatus.js` |
| Notifications | Sound, volume, repeat, desktop, quiet hours per event; defaults per role for the admin | `pages/NotificationSettings.jsx`, `hooks/useNotificationAlerts.js`, `utils/sounds.js` | `routes/notificationSettingsRoutes.js`, `services/notificationSettings.js`, `config/notificationEvents.js` |
| Notification centre | Every notification, acknowledge, who acknowledged, open the record | `pages/NotificationCentre.jsx` | `controllers/dashboardNotificationController.js`, `services/notificationEscalation.js` |
| Exports | Excel, CSV or PDF of a list page; one booking's confirmation, quotation or receipt | `components/ExportMenu.jsx` (Bookings, Customers, Reminders, Revenue History) | `routes/exportRoutes.js`, `services/exports/*` |

## Jobs that run on their own

| Job | What it does | Where |
| --- | --- | --- |
| Support automation | Expires waiting requests, escalates, runs payment deadlines, runs the offer lifecycle | `services/supportAutomationService.js` (every 30 s) |
| Broadcast worker | Sends the next waiting campaign, survives a restart | `services/broadcastWorker.js` (every 3 s) |
| Payment deadlines | Alerts or cancels when an advance deadline passes | `services/bookingPaymentDeadlineService.js` |
| Offer lifecycle | Marks an offer ended on its last day, warns a day before | `services/offerLifecycle.js` (every 10 min, from support automation) |
| System status alerts | One dashboard notification per failing check per day | `services/systemStatusAlerts.js` (every 15 min, from support automation) |
| Reminder queue | Sends follow-ups the bot promised | `services/reminderQueue.js`, `services/reminderAutoReply.js` |

## What the bot asks the CRM for

| Call | Why |
| --- | --- |
| `GET /api/settings/agent-prompt/public?restaurantId&phone` | The whole prompt, with the customer brief, the agent team, live offers and the booking draft |
| `POST /api/bot/draft/update` | The next question or the priced quote (the only price the customer may hear) |
| `POST /api/message-templates/render` | A finished sentence in the customer's language |
| `GET /api/menus/public` | Live menu, prices and active offers |
| `GET /api/bookings/customer-context` | This customer's bookings and payment state |
| `POST /api/bot/check-reply` | Safety check on the AI's answer; a wrong-language reply is recorded |
| `POST /api/whatsapp/delivery-status` | What WhatsApp did with each message we sent |

## Rules that hold everywhere

- Every customer-facing sentence comes from a message template, in English, Roman Urdu and Urdu.
- Every price comes from the server. The AI never works one out.
- Every error has a code in `errors/catalog.js`; a 500 never shows its raw message to a user.
- No business value is written in code: `npm run check:hardcoded` guards this.
- Every CRM call in the workflow must exist, carry auth, a timeout and an error branch: `npm run check:workflow` guards this.
