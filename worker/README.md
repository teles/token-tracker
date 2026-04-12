# Token Tracker Reminder Worker (Cloudflare)

Worker responsible for:

- Receiving push subscription + account reminder schedule sync from frontend (`POST /api/push/sync`)
- Running a cron every 30 minutes
- Sending Web Push notifications when:
  - account reminder is enabled
  - current local time reached account reminder time
  - current local date is in account `plannedOnDates`
  - no push was sent yet for this account/date

## 1. Install

```bash
cd worker
pnpm install
```

## 2. Create D1 database

```bash
pnpm wrangler d1 create token-tracker-reminders
```

Copy returned `database_id` into `wrangler.toml` (`[[d1_databases]]`).

## 3. Run schema

```bash
pnpm wrangler d1 execute token-tracker-reminders --file=./schema.sql
```

## 4. Generate VAPID keys

```bash
pnpm run vapid:generate
```

Set generated values as Worker secrets:

```bash
pnpm wrangler secret put VAPID_PUBLIC_KEY
pnpm wrangler secret put VAPID_PRIVATE_KEY
```

Optional:

```bash
pnpm wrangler secret put VAPID_SUBJECT
pnpm wrangler secret put ALLOWED_ORIGIN
```

## 5. Deploy

```bash
pnpm run deploy
```

## 6. Frontend env

In app frontend environment:

```bash
VITE_PUSH_REMINDER_SYNC_ENDPOINT=https://<your-worker-domain>/api/push/sync
VITE_PUSH_VAPID_PUBLIC_KEY=<same VAPID_PUBLIC_KEY>
```

## Notes

- Cron schedule is set in `wrangler.toml` (`*/30 * * * *`).
- This MVP sends push notifications without encrypted payload body, so the service worker displays a generic reminder message.
- Account-specific routing still works after opening the app because the app validates due reminders per account locally.
