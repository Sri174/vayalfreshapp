# Phase 2 verification

## SMS integration gate
Real delivery has not been verified. Registration, login and reset require an OTP and fail closed when the gateway is unavailable. The explicit npm run local launcher uses code 246810 on loopback in development with vayal-local.sqlite. It does not invoke the gateway. The ordinary API command still requires the gateway. Do not deploy with test credentials.

The proposed adapter in apps/api/identity.ts sends an HTTPS POST to SMS_URL with an Authorization Bearer header using SMS_TOKEN. JSON fields are to (Indian number with +91 prefix), code (six digits), purpose (register, login or reset), and optional templateId from SMS_TEMPLATE_ID. The expected reply is a 2xx JSON object with accepted set to true. Redirects are refused. The timeout is eight seconds. Compare the provider documentation against this contract before testing. Never place credentials in frontend settings or commit .env.

Configure the root .env and restart the API. With recipient consent use an Indian test number on the registration page. Confirm receipt and code acceptance, then check replay rejection. After the resend interval, confirm sign-in and reset delivery. Do not send codes or passwords in chat. SMS_TEST_PHONE is reserved for a separately authorized live test and does not trigger outbound messages on startup.

## Permission matrix

| Role | Authorized scope |
|---|---|
| Customer | Own shopping, orders and cancellation |
| Farmer | Create and read own offers |
| Procurement | Read submitted offers |
| Warehouse | Read stock batches |
| Delivery | Read assigned packed or dispatched orders |
| Support | Read order IDs, timestamps and states |
| Operations | Read offers, batches, active dispatches and areas |
| Finance | Read delivered sales totals |
| Admin | Coverage, offers, intake, orders, storefront settings, reports |
| Super administrator | Admin access plus role assignment and activation for other accounts |

Staff worklists are read-only. Business write workflows beyond the existing admin and farmer actions belong to subsequent phases. Create an account via /shop first, then a super administrator can assign staff access under Account security. Use /staff after reassignment. Super administrators cannot edit their own role or disable themselves. Register the first one at /admin using the super administrator selector and the private SUPERADMIN_KEY from npm run keys. Protect the enrollment keys like administrator passwords.

## Session and recovery controls
All users sign in using password and phone verification. Codes are purpose-bound, single use, valid for five minutes and invalidated on API restart. Five guesses per code, one send per minute and five per hour per phone. Sixty sends per hour per API peer address. Behind the local web proxy this limit is shared. Ten credential attempts per phone in ten minutes trigger temporary lockout. An attempt includes successful submissions.

The vf cookie grants fifteen minutes of access. Renew session rotates the eight-hour vfr credential scoped to /account and invalidates the previous pair. Both cookies use HttpOnly and SameSite Strict. Run production with NODE_ENV=production and HTTPS for Secure cookies. Role changes, password reset and deactivation invalidate existing sessions. The schema upgrade signs out existing users.

## Tests
npm test runs the API and database tests using disposable data. Run npm run build followed by node smoke.cjs with port 3001 free for HTTP proxy checks. These do not demonstrate carrier delivery or validate external account configuration.

