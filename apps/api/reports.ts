import type { DatabaseSync } from "node:sqlite";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
import { atomic } from "./database";
import { can } from "./identity";

const query = z.object({
	report: z.enum(["audit", "sales", "movements", "access", "suppliers"]),
	page: z.coerce.number().int().min(1).max(100000),
	since: z.iso.date().or(z.literal("")).default(""),
});
export function report(db: DatabaseSync, cookie: string, value: unknown) {
	const u = session(db, cookie);
	const d = query.safeParse(value);
	if (!d.success) throw new BadRequestException();
	const { report, page, since } = d.data;
	const queries = {
		audit: ["admin", "SELECT id,actor,action,details,created FROM history"],
		sales: ["report", "SELECT * FROM delivered"],
		movements: ["intake", "SELECT * FROM movements"],
		access: [
			"manage",
			"SELECT id,subject,event,datetime(at/1000,'unixepoch') created FROM audit",
		],
		suppliers: [
			"procure",
			"SELECT supplier_orders.*,name FROM supplier_orders JOIN suppliers ON suppliers.id=supplier_orders.supplier",
		],
	};
	const [right, source] = queries[report];
	if (!can(u.role, right)) throw new ForbiddenException();
	const rows = db
		.prepare(
			`SELECT * FROM (${source}) WHERE created>=? ORDER BY id DESC LIMIT 26 OFFSET ?`,
		)
		.all(since, (page - 1) * 25);
	return { page, more: rows.length > 25, rows: rows.slice(0, 25) };
}
export function audited<T>(
	db: DatabaseSync,
	cookie: string,
	body: unknown,
	work: () => T,
) {
	const u = session(db, cookie);
	return atomic(db, () => {
		const action = z
			.object({
				action: z.string().max(48),
				id: z.number().optional(),
				ref: z.string().max(64).optional(),
				pin: z.string().max(10).optional(),
			})
			.parse(body);
		const result = work();
		if (action.action !== "quote")
			db.prepare("INSERT INTO history(actor,action,details) VALUES(?,?,?)").run(
				u.id,
				action.action,
				JSON.stringify(action),
			);
		return result;
	});
}
