# Release checklist (steps P10.1, P10.2, P10.8)

The owner runs every step below. Claude never deploys, never touches the production database and never changes the
production n8n. Do the whole list on **staging first**, then repeat it on production.

Versions: the backend version is in `crm-backend-main/package.json` and is returned by `GET /health`
(`{"status":"OK","version":"1.0.0"}`). The frontend version is in `hotel_crm_frontend-main/package.json` and is shown in
the sidebar footer under the copyright line. Raise both before a release (for example 1.0.0 to 1.1.0).

## 0. Staging (once, step P10.1)

Staging is a second backend, database, frontend and n8n workflow with a WhatsApp **test** number. Its `.env`:

```
NODE_ENV=staging
MONGODB_URI=<the staging database, never the production one>
PRODUCTION_DB_HOSTS=<host name(s) of the production MongoDB, comma separated>
WHATSAPP_PHONE_NUMBER_ID=<the test number>
WHATSAPP_ACCESS_TOKEN=<token of the test number>
ALLOWED_ORIGINS=<the staging frontend address>
```

With `NODE_ENV=staging` the server refuses to start when `PRODUCTION_DB_HOSTS` is missing or when `MONGODB_URI` uses
one of those hosts. The host name is the part after `@` in the connection string, for example
`crmpanelcluster0.0ptdmxz.mongodb.net`. Give staging its own cluster (or at least its own host), not just another
database name on the production cluster.

## 1. Before the release

1. Every check passes on the release branch:
   ```
   cd crm-backend-main && npm ci && npm test && npm run check:hardcoded && npm run check:workflow
   cd ../hotel_crm_frontend-main && npm ci && npm run lint && npm run check:hardcoded && npm test && npm run build
   ```
   GitHub Actions runs the same on every push (`.github/workflows/ci.yml` in each repository).
2. Read the newest rows of `docs/BUILD-STATUS.md`: every "Workflow impact" line and every owner action.
3. Run the `git rm` list in BUILD-STATUS ("Files to remove") if it is not done yet, and commit.

## 2. Backup (step P10.2)

Take a backup right before every deploy, plus one every day (keep 30 days). It needs the MongoDB Database Tools
(`mongodump`, `mongorestore`), installed on the machine that runs it.

```
# one file per backup, named by date and time
mongodump --uri="<MONGODB_URI of the environment>" --gzip --archive="hotel-crm-$(date +%Y%m%d-%H%M).archive.gz"
```

Keep the archive somewhere other than the database server. On MongoDB Atlas you can also turn on Cloud Backup for the
cluster (daily snapshots, 30-day retention) and keep `mongodump` for the before-deploy copy.

Pictures, PDFs, videos and voice notes live in Cloudinary, not in MongoDB. List them in the backup report:
Cloudinary console, Media Library, export the asset list (or keep Cloudinary's own backup option on).

### Restore drill (once on staging, and time it)

```
mongorestore --uri="<STAGING MONGODB_URI>" --gzip --archive="hotel-crm-YYYYMMDD-HHMM.archive.gz" --drop
```

`--drop` replaces the collections in the target, so only ever point it at staging, or at production in a real
emergency. Write down how long the restore took and that login, bookings and chats looked right afterwards.

## 3. Deploy the backend

1. Set every value from `.env.example` that is new since the last release.
2. Deploy the backend. Start-up checks the settings and stops with a readable message if one is missing.
3. Watch the log for "MongoDB Connected" and no "Menu seed failed".
4. Open `GET /health` and check the version.
5. Database changes in this plan are made by the idempotent seeds at start (they only add what is missing and never
   overwrite what staff changed). There is no separate migration step yet (P10.3 is not built).

## 4. Import the workflow

Only when the newest BUILD-STATUS rows say "Workflow impact" is not "none".

1. In n8n, export the running workflow first (that is its rollback copy).
2. Import `n8n-workflows/Hotel d'GATES - WhatsApp AI Booking Bot.json` (the one workflow file).
3. Check the "Workflow settings" node (CRM address, WhatsApp API version, hotel id) and the credentials, then activate.

## 5. Deploy the frontend

Build with `VITE_API_URL` set to that environment's API address, deploy, open the CRM and check the version in the
sidebar footer.

## 6. Smoke tests (each one must pass)

1. Sign in as an admin and as a manager.
2. Dashboard, Bookings, Customers and WhatsApp Chats open and show data.
3. From the test WhatsApp number: ask a price, then make a booking through the bot. The booking appears as pending,
   the payment message arrives with the right account and percentage, and the staff alert reaches the CS number.
4. Send a payment screenshot from the test number: staff alert A4 arrives, the booking shows the proof.
5. Ask for a person ("human please"): alert A1 arrives and the request shows in Human Agent Requests.
6. Broadcast a short message to the test number only: it arrives and the result box shows 1 sent.
7. Error Log shows no new INTERNAL_ERROR entries from the steps above.

The workflow staging checks in BUILD-STATUS ("Staging checks for the workflow") go on top of these when the workflow
was imported.

## 7. Rollback

1. Frontend: redeploy the previous build.
2. Backend: redeploy the previous version. The seeds only add records, so the older backend keeps working with them.
3. Workflow: import the copy exported in step 4.1.
4. Data: restore the backup from step 2 only when data was damaged; that loses everything written after the backup.

## 8. After the release

Note the date, the versions and who released in the table below, and keep the backup file name.

| Date | Backend | Frontend | Workflow imported | Backup file | Released by |
|---|---|---|---|---|---|
| | | | | | |
