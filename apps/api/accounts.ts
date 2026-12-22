import {
	argon2,
	createHash,
	randomBytes,
	randomUUID,
	timingSafeEqual,
} from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ForbiddenException,
	HttpException,
} from "@nestjs/common";
import { z } from "zod";
import { atomic } from "./database";
import { consume } from "./identity";
import { authorizeInvite } from "./invite";
export type User = { id: number; role: string };
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const derive = (password: string, salt: string) =>
	new Promise<Buffer>((resolve, reject) =>
		argon2(
			"argon2id",
			{
				message: password,
				nonce: salt,
				parallelism: 1,
				memory: 19456,
				passes: 2,
				tagLength: 32,
			},
			(e, b) => (e ? reject(e) : resolve(b)),
		),
	);
export function session(db: DatabaseSync, cookie = "", renew = false) {
	if (renew) {
		const key = hash(
			cookie.match(/(?:^|;\s*)vfr=([a-f0-9]{64})(?:;|$)/)?.[1] || "",
		);
		const user = db
			.prepare(
				"SELECT id,role,token FROM sessions JOIN users ON users.id=uid WHERE refresh=? AND expires>? AND active=1",
			)
			.get(key, Date.now()) as (User & { token: string }) | undefined;
		if (!user) throw new ForbiddenException();
		return user;
	}
	const token = hash(
		cookie.match(/(?:^|;\s*)vf=([a-f0-9]{64})(?:;|$)/)?.[1] || "",
	);
	const user = db
		.prepare(
			"SELECT id,role FROM sessions JOIN users ON users.id=uid WHERE token=? AND expires>? AND active=1",
		)
		.get(token, Date.now() + 27900000) as User | undefined;
	if (!user) throw new ForbiddenException();
	return { ...user, token };
}
export async function account(
	db: DatabaseSync,
	body: unknown,
	cookie: string,
	device = "Unknown",
) {
	const parsed = z
		.discriminatedUnion("action", [
			z.object({
				action: z.enum(["login", "register", "reset"]),
				phone: z.string().regex(/^[6-9]\d{9}$/),
				password: z.string().min(12).max(128),
				role: z
					.enum(["customer", "farmer", "admin", "superadmin", "staff"])
					.default("customer"),
				key: z.string().optional(),
				code: z.string().regex(/^\d{6}$/),
			}),
			z.object({ action: z.enum(["logout", "revoke", "rotate"]) }),
		])
		.safeParse(body);
	if (!parsed.success) throw new BadRequestException();
	const d = parsed.data;
	const now = Date.now();
	const issue = (u: User) => {
		const refresh = randomBytes(32).toString("hex");
		const token = randomBytes(32).toString("hex");
		db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
		db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?)").run(
			hash(token),
			u.id,
			now + 28800000,
			device.slice(0, 160),
			randomUUID(),
			hash(refresh),
		);
		return { role: u.role, token, refresh };
	};
	if (!("phone" in d)) {
		const u = session(
			db,
			cookie,
			d.action === "rotate" || !!cookie?.includes("vfr="),
		);
		return atomic(db, () => {
			if (d.action === "revoke")
				db.prepare("DELETE FROM sessions WHERE uid=?").run(u.id);
			else db.prepare("DELETE FROM sessions WHERE token=?").run(u.token);
			return d.action === "rotate"
				? issue(u)
				: { role: "", token: "", refresh: "" };
		});
	}
	const subject = hash(d.phone);
	if (
		Number(
			db
				.prepare(
					"SELECT COUNT(*) n FROM audit WHERE subject=? AND at>? AND event='attempt'",
				)
				.get(subject, now - 600000)?.n,
		) >= 10
	)
		throw new HttpException("Retry later", 429);
	const log = (event: string) =>
		db
			.prepare("INSERT INTO audit(subject,event,at) VALUES(?,?,?)")
			.run(subject, event, now);
	log("attempt");
	if (d.action === "register") authorizeInvite(db, d.role, d.phone, d.key);
	try {
		consume(db, d.phone, d.action, d.code);
	} catch (e) {
		log("code-rejected");
		throw e;
	}
	const existing = db.prepare("SELECT * FROM users WHERE phone=?").get(d.phone);
	const salt =
		d.action === "reset"
			? randomBytes(16).toString("hex")
			: String(existing?.salt ?? randomBytes(16).toString("hex"));
	const digest = await derive(d.password, salt);
	if (d.action === "reset") {
		if (!existing?.active) throw new ForbiddenException();
		return atomic(db, () => {
			db.prepare(
				"UPDATE users SET salt=?,digest=? WHERE id=? AND active=1",
			).run(salt, digest.toString("hex"), existing.id);
			db.prepare("DELETE FROM sessions WHERE uid=?").run(existing.id);
			log("password-reset");
			return { role: "", token: "", refresh: "" };
		});
	}
	if (
		d.action === "login" &&
		(!existing?.active ||
			!timingSafeEqual(digest, Buffer.from(String(existing.digest), "hex")))
	) {
		log("denied");
		throw new ForbiddenException();
	}
	return atomic(db, () => {
		if (d.action === "register") {
			if (existing) throw new ForbiddenException();
			authorizeInvite(db, d.role, d.phone, d.key, true);
			const result = db
				.prepare(
					"INSERT OR IGNORE INTO users(phone,role,salt,digest) VALUES(?,?,?,?)",
				)
				.run(d.phone, d.role, salt, digest.toString("hex"));
			if (!result.changes) throw new ForbiddenException();
			log("registered");
			return issue({ role: d.role, id: Number(result.lastInsertRowid) });
		}
		if (
			!existing?.active ||
			!timingSafeEqual(digest, Buffer.from(String(existing.digest), "hex"))
		)
			throw new ForbiddenException();
		if (
			!db
				.prepare(
					"SELECT 1 FROM users WHERE id=? AND active=1 AND digest=? AND role=?",
				)
				.get(existing.id, existing.digest, existing.role)
		)
			throw new ForbiddenException();
		log("signed-in");
		return issue({ role: String(existing.role), id: Number(existing.id) });
	});
}
