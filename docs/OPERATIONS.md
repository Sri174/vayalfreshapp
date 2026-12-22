# Operating the web release

Use Node 24.20+ in the 24.x series. Install from the lockfile. Start with isolated test data using README.md. The production deployment described here requires a separately provisioned host. GitHub Actions runs checks only.

## Configuration and enrollment
- Supply environment variables to processes through a secret manager. Never commit .env, .portal.env, .local-vault.key or databases. Production requires an explicit VAYAL_DB on a private persistent encrypted volume and independent 32-byte hex VAYAL_VAULT_KEY and METRICS_KEY values. Back up the document key separately. Losing it makes the encrypted documents inaccessible.
- Use NODE_ENV=production with HTTPS. Keep ports 3000 and 3001 on loopback behind a reverse proxy. The test launcher and sample script must never run in this environment. Set NEXT_PUBLIC_WEB_VERSION to a three-part number before the web build.
- Run npm ci, npm run build and npm run api. In another process run npx next start apps/web -H 127.0.0.1 -p 3000. Use one API writer with the current SQLite deployment. Scale testing requires a separate staging database.
- Production invitations use npm run invite -- superadmin PHONE with an explicit VAYAL_DB. Replace PHONE with the approved number. Each key expires after one day and is single-use. Reissuing for the same phone and role supersedes the old one. Supported invitation roles are farmer, admin and superadmin. Use a secure channel and do not log the command output. Development keys cannot authorize production enrollment.
- Live registration depends on the deferred SMS provider. Do not disable the verification step for staging.
- /metrics on the private API requires an Authorization Bearer value matching METRICS_KEY. Scrape at 30-second intervals. Alert on failed /health/ready, sustained 5xx responses, disk pressure or delayed background delivery. Monitor backup age and review successful restores.

## Files
Farm and assigned delivery images are JPEG, PNG or WebP up to 4 MB and 16 megapixels. The server decodes and re-encodes JPEG before encryption. Files use per-record nonces and authenticated metadata. Download access is restricted and logged. Store only fictional information in development. The local vault key is in .local-vault.key and is separate from production. A deployment still needs operator-approved retention, deletion and access review.

## Stock, delivery and reporting
For partial warehouse moves, specify a smaller quantity than the entire available balance. The child lot retains the source cost, expiry and quality, while purchased quantity remains on the parent. Reconciliation compares the movement ledger with available quantities. Return intake requires a delivered order and corresponding return case. Affected lots become quarantined and need inspection.

For production polygon validation, set POSTGIS_URL to a TLS-protected PostgreSQL connection with PostGIS enabled. Without it the API uses an experimental embedded PGlite extension for development. Enter a JSON polygon ring of longitude/latitude pairs in the admin delivery workspace. Close the ring by repeating the first pair. An empty ring restores PIN-only checks. A location is required for configured polygons. Staff routes use nearest-stop ordering from the first dispatched order. These are suggestions, not traffic estimates or turn-by-turn navigation.

The report archive returns 25 rows per page. Statements snapshot delivered lines and totals. They are operational summaries and do not represent statutory tax invoices. Accounting validation, payment and refund reconciliation remain separate. Demand validation compares four trailing windows with a held-out week after eight active weeks of data. Historical accuracy on real sales has not been established.

## Notifications and web updates
Registration of the service worker requires a production build and a secure browser context. Browser push requires VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT using a mailto address. Email uses an smtps:// SMTP_URL and SMTP_FROM. Use only generic, non-sensitive template text. Contacts must opt in. Validate address ownership and delivery with test recipients before rollout.
Run npm run worker only on an approved non-local database with VAYAL_SEND=enabled. The worker polls every five seconds, retries failures up to five attempts, checks consent and records results. Inspect failed jobs before manual intervention. It does not implement SMS.
Publish the web bundle before enabling a release. Use Optional or Recommended first. Confirm client adoption before raising the minimum. A mandatory or maintenance release can block administrator access too. Keep a tested rollback build and restricted database recovery access available.

