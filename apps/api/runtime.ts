import type { IncomingMessage, ServerResponse } from "node:http";
import { basename } from "node:path";
export function validateRuntime(env: NodeJS.ProcessEnv) {
	if (env.NODE_ENV !== "production") return;
	if (
		env.VAYAL_TEST_OTP ||
		!env.VAYAL_DB ||
		["vayal-local.sqlite", ":memory:"].includes(
			basename(env.VAYAL_DB).toLowerCase(),
		)
	)
		throw Error("Production requires a dedicated database and no local OTP");
	for (const k of ["VAYAL_VAULT_KEY", "METRICS_KEY"])
		if (!/^[a-f\d]{64}$/i.test(env[k] || ""))
			throw Error(`Missing 32-byte hex key: ${k}`);
	if (env.VAYAL_VAULT_KEY === env.METRICS_KEY)
		throw Error("Use independent keys");
}
export function monitor() {
	let requests = 0,
		errors = 0,
		time = 0,
		active = 0;
	return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("X-Frame-Options", "DENY");
		if (req.url === "/metrics") {
			if (
				!process.env.METRICS_KEY ||
				req.headers.authorization !== `Bearer ${process.env.METRICS_KEY}`
			) {
				res.writeHead(403);
				res.end();
				return;
			}
			res.setHeader("Content-Type", "text/plain; version=0.0.4");
			res.end(
				`${[
					`vayal_requests_total ${requests}`,
					`vayal_errors_total ${errors}`,
					`vayal_request_seconds_sum ${time}`,
					`vayal_inflight ${active}`,
					`vayal_uptime_seconds ${process.uptime()}`,
				].join("\n")}\n`,
			);
			return;
		}
		const start = performance.now();
		active++;
		res.once("close", () => {
			active--;
			requests++;
			time += (performance.now() - start) / 1000;
			if (res.statusCode >= 500 || !res.writableFinished) errors++;
		});
		next();
	};
}
