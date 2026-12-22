# Implementation and verification record

The repository includes a local implementation for each web phase. Shipping a public service requires external infrastructure, credentials, business content and professional review. The project has no production launch approval. Android, iOS, payment integrations and live SMS are deferred.

| Phase | Implementation | Verification |
|---|---|---|
| 1 | Migrations, health, protected metrics, backups and CI | Migration, rollback, restore and isolation checks |
| 2 | Ten roles, scoped records, expiring invitations, OTP, lockout, device management | Negative and positive access tests, local registration |
| 3 | Customer shop, bilingual controls, real illustrative photos, saved baskets, wishlist, coupons, checkout and help | Browser flow and automated accessibility scan. Some operational labels and generated messages remain in English. |
| 4 | Native clients | Deferred |
| 5 | Grower onboarding, protected images and banking records, purchase negotiations | Ownership, image decoding, encrypted storage, tamper rejection and purchase workflow |
| 6 | Quality controls, movement ledger, split transfers, quarantine, reconciliation and allocation | Stock, concurrent checkout, FEFO, FIFO, manual selection and split tests |
| 7 | PIN and polygon coverage, driver workflow, evidence, route suggestions, partial shipments, return cases | Embedded PostGIS boundary, route, ownership and stock release tests |
| 8 | Supplier ordering, operational controls, reports and audit history | Role checks, supplier transitions, pagination and bulk change tests |
| 9 | Web release notices, minimum version checks, worker and adoption counts | Version ordering, minimum, scheduling and maintenance tests |
| 10 | In-app messages and opt-in email and browser push jobs | Test transport for delivery, retry, consent and deduplication. No live messages sent. |
| 11 | Statements, variance checks, sales and costs | Delivered order calculations, statement immutability and isolation |
| 12 | Demand backtest, suggestions, customer segments and scoped help | Synthetic data only. No production accuracy claim. |
| 13 | Build, dependency audit, browser and HTTP checks, local load exercise and CI | See test logs and GitHub Actions. No live deployment. |

## External evidence still required
- Provision and validate hosted infrastructure, TLS, monitoring, encrypted off-host backups and a restore drill. Run a representative peak-load and independent security assessment.
- Establish business-approved policies, farmer stories and origins, reviewed translations and brand licensing. Current photographs illustrate the product types. They are not evidence of a supplier relationship.
- Verify email and push delivery with approved provider accounts. Confirm contact ownership and permissions. Exercise release rollback in staging.
- Review inventory with warehouse operators, route assumptions with local drivers, projections with historical sales and financial treatment with accounting professionals. Complete compliance and accessibility review and pilot signoff.
- Read docs/OPERATIONS.md, docs/LAUNCH_REVIEW.md and docs/RECOVERY.md. The four deferred integrations must be planned separately.

