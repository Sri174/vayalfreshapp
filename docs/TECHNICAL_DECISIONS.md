Next.js routes proxy to the NestJS API on loopback. SQLite transactions cover version upgrades, receipt checks, order lines, conditional stock decrements and cancellation. A client UUID per checkout prevents duplicate inventory reservations. Stock sells in whole kilograms and whole rupees. Expiry uses India time. Delivered margin excludes operating costs and does not establish payment.

Passwords use Node Argon2id. Phone challenges and session rotation are documented in docs/PHASE_2.md. Require HTTPS in production.

Use a single-host development environment. SQLite is not validated for multi-host deployment. Avoid concurrent releases and back up before migrations.

