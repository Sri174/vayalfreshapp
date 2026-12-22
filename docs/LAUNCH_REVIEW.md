# Launch review for Lunora Ventures Private Limited

Keep this build on loopback using fictional data. The following items need named owners, supporting evidence and approval before accepting real orders.

## Operations
- Verify coverage, slot capacity, product photos, grade, price units, batch expiry and traceability with the warehouse team. Rehearse recalls, rejected deliveries and damaged-stock quarantine.
- Confirm physical access controls, backup encryption, retention and restore timing. Compare stock, movement totals, customer order totals and delivered report figures after a restore.
- Review the four-week estimates against actual demand. Never place purchases or change prices automatically.

## Professional review
- Ask Indian privacy counsel to assess personal data notices, purposes, consent, retention, account deletion and grievance handling.
- Have counsel review e-commerce disclosures, consumer complaints, cancellation and return terms. Replace all local test notices before launch.
- Have food safety specialists review licensing, packaging, labelling and transport practices for each product category.
- Have finance professionals verify invoice format, discounts, taxes, fees and rounding before using reports in accounts.

## Deployment and release
1. Use a separate staging environment with an approved HTTPS origin, encrypted storage, monitored backups and protected secrets. Do not use local.cjs, sample.cjs or VAYAL_TEST_OTP in staging or production. Reject startup if local flags or sample databases are present.
2. Run npm ci, npm run check, npm test, npm run build, node smoke.cjs and node local-check.cjs in an isolated build environment. Set NEXT_PUBLIC_WEB_VERSION during the production web build to a numeric three-part version.
3. Review dependency audit results, perform independent security and accessibility assessments, exercise peak ordering load, test expiry and restore in staging, and record results. The local smoke suite is insufficient for launch approval.
4. Keep the API private. Proxy the web service over HTTPS to the co-located backend. Exercise cookie scope, redirects, rate limits, upstream errors and rollback. Do not publish a mandatory update until the target version is live and reachable.
5. Monitor readiness and error rates, test alerts, rehearse a limited pilot and retain a rollback build and verified pre-upgrade backup. Record launch approval separately.
