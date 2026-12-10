# Hotel CRM - Domain and Deployment Guide

This document records the custom-domain setup for the Hotel CRM frontend, backend, and WhatsApp workflow. It describes the intended production configuration and the changes made in the project files. Hosting dashboards and the live n8n instance must still be checked in their respective accounts.

## 1. Production domains and services

| Component | Domain / service | Hosting or provider | Purpose |
|---|---|---|---|
| CRM frontend | `https://dgates.upsellerai.com` | Vercel | Staff-facing CRM website |
| CRM backend API | `https://api.upsellerai.com` | Hostinger Node.js app | REST API, authentication, and Socket.IO |
| DNS management | `upsellerai.com` | Namecheap | DNS records for the root domain and subdomains |
| WhatsApp automation | n8n workflow | n8n account | Receives and processes WhatsApp messages |

The website and API use different subdomains under `upsellerai.com`. The root domain `upsellerai.com` is not the API domain. The existing root-domain and `dgates` DNS records should not be changed when maintaining the `api` record.

## 2. DNS and backend domain

The Namecheap DNS record added for the backend is:

| Type | Host | Value | TTL |
|---|---|---|---|
| A Record | `api` | `45.137.159.106` | Automatic |

This record points `api.upsellerai.com` to the Hostinger server IP. It does not replace the root (`@`) record or the frontend (`dgates`) record.

In Hostinger, the Node.js backend must be configured to serve the `api.upsellerai.com` hostname. HTTPS must be active for that hostname before using it as the production API URL. DNS propagation and certificate issuance can take time after a DNS or hosting change.

Previously, the API hostname resolved to the configured server and HTTPS requests to the API health/test routes succeeded. Recheck the live hostname after future DNS, hosting, or certificate changes:

- `https://api.upsellerai.com/` - backend root response
- `https://api.upsellerai.com/health` - health response
- `https://api.upsellerai.com/api/test` - API test response

These are availability checks only. They do not prove that login, database access, or every protected API route is working.

## 3. Frontend configuration on Vercel

The Vercel frontend project should have `dgates.upsellerai.com` attached as its production domain. In **Vercel Project -> Settings -> Environment Variables**, set the following for the **Production** environment:

| Variable | Production value |
|---|---|
| `VITE_API_URL` | `https://api.upsellerai.com/api` |
| `VITE_SOCKET_URL` | `https://api.upsellerai.com` |
| `VITE_RESTAURANT_ID` | `restaurant-1` |

After changing Vercel environment variables, redeploy the frontend. Vite embeds `VITE_*` values during the build; changing a setting without a new deployment does not update the already-built website.

The frontend code in `src/utils/constants.js` uses these production URLs as fallbacks. In development, it defaults to `http://localhost:5000/api` for the API and `http://localhost:5000` for Socket.IO. A developer's local `.env` may therefore use localhost and should not be copied into Vercel's Production environment.

## 4. Backend production configuration

The backend runs as a Node.js service on Hostinger and is expected to receive requests for `api.upsellerai.com`. Keep the backend's private settings in Hostinger's environment-variable settings or its private server-side `.env`; do not put backend secrets in the frontend or this document.

At minimum, confirm that the backend has its required production configuration, including:

- `NODE_ENV=production`
- `MONGODB_URI`
- `JWT_SECRET`
- `N8N_API_KEY` (must match the private key configured for n8n)

The backend configuration guide lists the other integrations and required values: [`BACKEND_ENV_SETUP.md`](./BACKEND_ENV_SETUP.md).

### CORS and browser authentication

- The backend allows the CRM origin `https://dgates.upsellerai.com` in `config/allowedOrigins.js`.
- API CORS allows credentials. The frontend must send credentialed requests so the browser includes the login cookie.
- In production, the backend login cookie is `HttpOnly`, `Secure`, and `SameSite=None` (see `utils/authCookie.js`). JavaScript cannot read the `HttpOnly` cookie.
- State-changing browser requests are also checked against allowed origins.
- If the frontend domain changes, update the backend allowed-origin configuration, redeploy the backend, and then rebuild/redeploy the frontend.

After changing backend environment variables or code, restart/redeploy the Hostinger Node.js app so the running service loads the new configuration.

## 5. n8n workflow connection

The exported workflow at [`n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json`](./n8n-workflows/Hotel%20d%27GATES%20-%20WhatsApp%20AI%20Booking%20Bot.json) has been updated to call `https://api.upsellerai.com` instead of the temporary Hostinger hostname. The matching n8n setup instructions are in [`n8n-workflows/N8N_CREDENTIALS.md`](./n8n-workflows/N8N_CREDENTIALS.md).

Updating the exported JSON in this repository does **not** automatically change the workflow already running in the n8n account. To update the live workflow:

1. Back up or download the currently active workflow.
2. Import the updated JSON into n8n, or update the backend URLs in the existing workflow.
3. Check that the imported nodes still use the correct n8n credentials and that `N8N_API_KEY` matches the backend's private setting. Do not put secret values in this document.
4. Run test executions for a text message, a media/menu request, and a booking/API action.
5. Ensure only the intended workflow is active. Avoid leaving both old and newly imported copies active, which can cause duplicate replies.

## 6. Recommended deployment and verification order

1. Confirm the Namecheap `api` A record points to the Hostinger server and leave unrelated DNS records unchanged.
2. Confirm Hostinger has the `api.upsellerai.com` hostname attached and HTTPS is active.
3. Check the backend health/test routes listed above.
4. Set the Vercel Production variables in Section 3 and deploy the frontend.
5. Open the CRM using `https://dgates.upsellerai.com`, sign in, and verify a protected page/API request works.
6. Confirm Socket.IO connects to `https://api.upsellerai.com`.
7. Update and test the live n8n workflow separately as described in Section 5.

## 7. Troubleshooting

| Symptom | What to check |
|---|---|
| API hostname does not resolve | Check the Namecheap `api` A record, the Hostinger server IP, and DNS propagation. Do not change the root or `dgates` records as a workaround. |
| HTTPS/certificate error | Confirm the hostname is attached to the Hostinger app and wait for the certificate to become active before testing login. |
| Frontend still calls localhost or the old hostname | Check Vercel Production environment variables, then create a fresh frontend deployment. Browser cache alone cannot correct a build made with incorrect environment values. |
| Login succeeds but protected requests return 401 | A `GET /api/auth/me` returning 401 before login is expected. After a successful login, check that the browser accepts and sends the `crm_token` cookie; do not copy or share cookie contents. Also confirm production cookie settings and credentialed requests. |
| Browser reports a CORS error | Confirm the request's website origin is `https://dgates.upsellerai.com` and that it is allowed by backend configuration. |
| Socket.IO does not connect | Confirm `VITE_SOCKET_URL` is `https://api.upsellerai.com`, the backend is running, and the frontend has been rebuilt after changing the setting. |
| n8n still calls the temporary hostname | The repository export and live n8n workflow are separate. Import/update the live workflow and verify its request nodes. |

Do not share passwords, JWTs, API keys, database URLs, or cookie values in documentation, screenshots, or chat.

## 8. Server-side broadcast schedules

Broadcast schedules created in the CRM are saved in MongoDB and processed by the backend scheduler. Closing the dashboard or restarting the Node.js process does not remove a schedule. The worker starts after MongoDB connects, polls due schedules, and atomically claims each job so multiple backend instances do not normally process the same job concurrently.

- Keep the backend host and MongoDB available. A one-time job that becomes due during an outage will be picked up after the service returns. A recurring schedule runs at most once after downtime and then calculates its next future occurrence; it does not send a burst for every missed recurrence.
- Recurring times use `Asia/Karachi`. A one-time date/time is interpreted by the browser and sent as an absolute timestamp.
- The worker retries failures up to three times with delays, then marks the job failed. A staff member can use **Run now** to retry it.
- If one text/media delivery fails for a customer, the sender still attempts the other supported parts and records a partial result with the failed media type and provider error.
- The authenticated schedule-management API is under `/api/customers/broadcast/jobs` (list/create, pause/resume, run-now, and delete). The existing `/api/customers/broadcast` endpoint remains the sender used by both manual and scheduled campaigns.
- Campaign text and media URLs are stored with the schedule. Continue to use HTTPS media links and the same Meta-approved templates and 24-hour WhatsApp rules as manual campaigns.
- Delivery is not mathematically exactly-once: if Meta accepts a message and the backend crashes before recording the job result, recovery may send that campaign again. Review job results and WhatsApp/CRM history when investigating a crash near a send.
- Older schedules stored only in a browser's local storage are not migrated automatically. Recreate them in the Broadcast page after deploying this change.

After deploying the backend and frontend, sign in, create a future test schedule, close the Broadcast page, then check the job result after its due time. Confirm MongoDB is available and the backend logs show `Persistent broadcast scheduler started.` after deployment.
