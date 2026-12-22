import type { DatabaseSync } from "node:sqlite";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
import { atomic } from "./database";
import { can, rights, roles } from "./identity";
export function security(db: DatabaseSync, cookie: string, body?: unknown) {
	const u = session(db, cookie);
	const manage = can(u.role, "manage");
	if (body !== undefined) {
		const parsed = z
			.discriminatedUnion("action", [
				z.object({ action: z.literal("end"), sid: z.string().uuid() }),
				z.object({ action: z.literal("deactivate") }),
				z.object({
					action: z.literal("staff"),
					id: z.number().int().positive(),
					role: z.enum(roles),
					active: z.boolean(),
				}),
			])
			.safeParse(body);
		if (!parsed.success) throw new BadRequestException();
		const d = parsed.data;
		atomic(db, () => {
			if (d.action === "end") {
				if (
					!db
						.prepare("DELETE FROM sessions WHERE sid=? AND uid=?")
						.run(d.sid, u.id).changes
				)
					throw new ForbiddenException();
			} else if (d.action === "deactivate") {
				if (manage) throw new ForbiddenException();
				db.prepare("UPDATE users SET active=0 WHERE id=?").run(u.id);
				db.prepare("DELETE FROM sessions WHERE uid=?").run(u.id);
			} else {
				if (
					!manage ||
					d.id === u.id ||
					!db
						.prepare("UPDATE users SET role=?,active=? WHERE id=?")
						.run(d.role, Number(d.active), d.id).changes
				)
					throw new ForbiddenException();
				db.prepare("DELETE FROM sessions WHERE uid=?").run(d.id);
			}
			db.prepare("INSERT INTO audit(subject,event,at) VALUES(?,?,?)").run(
				String(u.id),
				JSON.stringify(d),
				Date.now(),
			);
		});
		return { ok: true };
	}
	return {
		role: u.role,
		permissions: rights[u.role],
		sessions: db
			.prepare(
				"SELECT device,sid,expires,token=? AS current FROM sessions WHERE uid=? AND expires>?",
			)
			.all(u.token, u.id, Date.now()),
		users: manage
			? db.prepare("SELECT id,phone,role,active FROM users").all()
			: [],
		roles: manage ? roles : [],
	};
}
