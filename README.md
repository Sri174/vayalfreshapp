# Vayal Fresh
A local web marketplace for Lunora Ventures Private Limited. Node 24.20+ in the Node 24 series and npm are sufficient. No Docker or external database is required.

## Run on Windows
From the project directory in PowerShell, install dependencies once with npm.cmd ci. Display the private enrollment keys with npm.cmd run keys. To populate a fresh local database with six fictional listings, run npm.cmd run sample once before the first real offer. Skip that command for an empty test shop.

    npm.cmd run local

Open a second terminal in the same directory.

    npm.cmd run web

Visit http://127.0.0.1:3000. Keep both terminals open. Stop with Ctrl+C. Local mode starts the API on port 3001, uses **vayal-local.sqlite**, and never sends SMS. Use only fictional information. Never expose this server on the internet. Everyone with access knows the test code.

## Sign in
At /shop choose Create an account. Use a fictional ten-digit mobile number beginning with 6–9 and a test password of 12–128 characters. Select Send code, enter **246810**, and register. The same test code works for sign-in and reset only after requesting a fresh challenge. Each challenge is single-use, expires in five minutes and allows five attempts. Wait one second between test requests. The five-send hourly cap per number still applies.

Use separate browser profiles for simultaneous roles. The site stores an HttpOnly session cookie shared across tabs. Renew from Account security after 15 minutes. A page reload can require a new sign-in.

| Page | Workflow |
|---|---|
| /shop | Customer registration, profile, addresses, wishlist, tickets, basket, checkout, tracking and cases |
| /farmer | Register with FARMER_KEY, submit farm verification details and offers, review procurement requests |
| /admin | Register with ADMIN_KEY. For user management select super administrator and use SUPERADMIN_KEY. |
| /staff | Sign in after a super administrator assigns a staff role to a registered account |
| http://127.0.0.1:3001/docs | Development API explorer |

## Exercise the operational flow
1. For sample checkout, use PIN 641001, choose a slot and review the calculated total. No payment is taken.
2. For procurement, submit a farm and an offer. In the admin Workspace verify the farm, refresh, then use Proposals to request a purchase. Accept in the farmer Workspace. Alternatively the administrator can approve an offer directly before negotiations.
3. Refresh the admin operations panel, receive the batch, check quantity, grade, retail rate and expiry. Add catalogue information. Photo paths are relative to apps/web/public and must match /products/name.webp, .png or .jpg. Place only approved images there.
4. Enable coverage in the admin portal and optionally set a delivery fee and pipe-separated slots. Configure discounts and coupons. The greater of the item discount and coupon applies per line. All prices and fees are whole INR. Review tax configuration with a qualified professional before live use.
5. Place an order. In admin, progress through Accepted, Picking, Packing and Packed. Assign a verified available driver serving the PIN before dispatch. Assigned deliveries require evidence from the driver's /staff page. Refresh each independent panel to see updates.
6. Check financial reports, order events, inboxes and stock movements. Demand figures use the previous 28 days of delivered quantities and need four sample orders. They do not change stock.

## Verification and deployment
Run npm.cmd run check, npm.cmd test, npm.cmd run build, node smoke.cjs, then node local-check.cjs with port 3001 free. The last two require the compiled backend from npm test. The launcher test uses an isolated temporary directory.

The separate npm.cmd run api command uses VAYAL_DB or vayal.sqlite and requires a configured SMS provider. Keep .env, .portal.env, backups and database files private. See docs/PHASE_2.md, docs/RECOVERY.md and IMPLEMENTATION_STATUS.md. No public deployment is included.

## Release verification
See [Operations](docs/OPERATIONS.md) for invitation issuance, document keys, optional PostGIS hosting, notification workers and versioned releases. The [phase record](IMPLEMENTATION_STATUS.md) separates local results from external launch checks. Run node load-check.cjs and node browser-check.cjs after building. The latter uses Chrome on Windows and Playwright Chromium elsewhere. It creates temporary data and checks the browser flow at mobile and desktop sizes.

## Photography
The app credits photographers and licenses on the homepage and in apps/web/app/photos.json. The photographs are illustrative. Original files and displayed adaptations retain their respective terms. All CC BY-SA 4.0 photographs remain under that license. The banana photograph is CC0. Character artwork is AI-generated.
