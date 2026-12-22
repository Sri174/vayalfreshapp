import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { atomic, open } from "./database";
import { phoneSchema } from "./identity";

const digest = (key: string) => createHash("sha256").update(key).digest("hex");
export function invite(db: DatabaseSync, role: string, phone: string) {
	phoneSchema.parse(phone);
	z.enum(["admin", "superadmin", "farmer"]).parse(role);
	const key = randomBytes(32).toString("base64url");
	atomic(db, () => {
		db.prepare(
			"UPDATE invites SET used=? WHERE phone=? AND role=? AND used IS NULL",
		).run(Date.now(), phone, role);
		db.prepare("INSERT INTO invites VALUES(?,?,?,?,NULL)").run(
			digest(key),
			phone,
			role,
			Date.now() + 86400000,
		);
		db.prepare("INSERT INTO audit VALUES(NULL,?,?,?)").run(
			digest(phone),
			`invite-${role}`,
			Date.now(),
		);
	});
	return key;
}
export function authorizeInvite(
	db: DatabaseSync,
	role: string,
	phone: string,
	key = "",
	redeem = false,
) {
	if (role === "customer") return;
	if (!key || role === "staff") throw new ForbiddenException();
	if (
		process.env.NODE_ENV !== "production" &&
		process.env[`${role.toUpperCase()}_KEY`] === key
	)
		return;
	const args = [digest(key), phone, role, Date.now()];
	const where =
		" WHERE digest=? AND phone=? AND role=? AND expires>? AND used IS NULL";
	const ok = redeem
		? db.prepare(`UPDATE invites SET used=?${where}`).run(Date.now(), ...args)
				.changes
		: db.prepare(`SELECT 1 FROM invites${where}`).get(...args);
	if (!ok) throw new ForbiddenException();
}
if (require.main === module) {
	if (!process.env.VAYAL_DB) throw Error("Select VAYAL_DB explicitly");
	const db = open();
	try {
		process.stdout.write(`${invite(db, process.argv[2], process.argv[3])}\n`);
	} finally {
		db.close();
	}
}
