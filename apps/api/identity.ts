import {
	createHmac,
	randomBytes,
	randomInt,
	timingSafeEqual,
} from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ForbiddenException,
	HttpException,
	ServiceUnavailableException,
} from "@nestjs/common";
import { z } from "zod";
export const roles = [
	"customer",
	"farmer",
	"procurement",
	"warehouse",
	"delivery",
	"support",
	"operations",
	"finance",
	"admin",
	"superadmin",
] as const;
export const rights: Record<string, string[]> = {
	customer: ["shop"],
	farmer: ["offer"],
	procurement: ["procure"],
	warehouse: ["intake"],
	delivery: ["dispatch"],
	support: ["support"],
	operations: ["procure", "intake", "dispatch", "coverage"],
	finance: ["report"],
	admin: [
		"admin",
		"procure",
		"intake",
		"dispatch",
		"coverage",
		"report",
		"support",
	],
	superadmin: [
		"admin",
		"procure",
		"intake",
		"dispatch",
		"coverage",
		"report",
		"support",
		"manage",
	],
};
export function can(role: string, permission: string) {
	return rights[role]?.includes(permission) ?? false;
}
const pepper = randomBytes(32);
const mac = (phone: string, purpose: string, code: string) =>
	createHmac("sha256", pepper)
		.update([phone, purpose, code].join("/"))
		.digest();
export const sms = {
	async send(phone: string, code: string, purpose: string) {
		const url = new URL(process.env.SMS_URL || "about:blank");
		if (url.protocol !== "https:" || !process.env.SMS_TOKEN) throw Error();
		const response = await fetch(url, {
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(8000),
			headers: {
				Authorization: `Bearer ${process.env.SMS_TOKEN}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				to: `+91${phone}`,
				code,
				purpose,
				templateId: process.env.SMS_TEMPLATE_ID,
			}),
		});
		if (!response.ok || (await response.json()).accepted !== true)
			throw Error();
	},
};
export const phoneSchema = z.string().regex(/^[6-9]\d{9}$/);
export async function challenge(db: DatabaseSync, body: unknown, ip: string) {
	const parsed = z
		.object({
			phone: phoneSchema,
			purpose: z.enum(["login", "register", "reset"]),
		})
		.safeParse(body);
	if (!parsed.success) throw new BadRequestException();
	const { phone, purpose } = parsed.data;
	const local = process.env.VAYAL_TEST_OTP === "1";
	if (
		local &&
		(process.env.NODE_ENV !== "development" ||
			process.env.VAYAL_DB !== "vayal-local.sqlite" ||
			ip !== "127.0.0.1")
	)
		throw new ServiceUnavailableException();
	const now = Date.now();
	db.prepare("DELETE FROM sends WHERE at<?").run(now - 3600000);
	if (
		db
			.prepare("SELECT 1 FROM sends WHERE phone=? AND at>?")
			.get(phone, now - (local ? 1000 : 60000)) ||
		Number(
			db.prepare("SELECT count(*) n FROM sends WHERE phone=?").get(phone)?.n,
		) >= 5 ||
		Number(db.prepare("SELECT count(*) n FROM sends WHERE ip=?").get(ip)?.n) >=
			60
	)
		throw new HttpException("Rate limited", 429);
	db.prepare("INSERT INTO sends VALUES(?,?,?)").run(phone, ip, now);
	const code = local ? "246810" : randomInt(100000, 1000000).toString();
	const digest = mac(phone, purpose, code);
	db.prepare("INSERT OR REPLACE INTO otp VALUES(?,?,?,?,0)").run(
		phone,
		purpose,
		digest,
		now + 300000,
	);
	try {
		if (!local) await sms.send(phone, code, purpose);
	} catch {
		db.prepare("DELETE FROM otp WHERE phone=? AND digest=?").run(phone, digest);
		throw new ServiceUnavailableException();
	}
	return local ? { sent: true, local: true } : { sent: true };
}
export function consume(
	db: DatabaseSync,
	phone: string,
	purpose: string,
	code: string,
) {
	const row = db
		.prepare(
			"UPDATE otp SET attempts=attempts+1 WHERE phone=? AND purpose=? AND expires>? AND attempts<5 RETURNING digest",
		)
		.get(phone, purpose, Date.now());
	if (
		!row ||
		!timingSafeEqual(mac(phone, purpose, code), row.digest as Uint8Array)
	)
		throw new ForbiddenException();
	db.prepare("DELETE FROM otp WHERE phone=?").run(phone);
}
