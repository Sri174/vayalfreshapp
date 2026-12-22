import type { DatabaseSync } from "node:sqlite";
import { ForbiddenException } from "@nestjs/common";
import { session } from "./accounts";
import { can } from "./identity";
export function invoice(db: DatabaseSync, cookie: string, id: number) {
	const u = session(db, cookie);
	const row = db
		.prepare(
			"SELECT issued,snapshot FROM invoices JOIN orders ON orders.id=oid WHERE oid=? AND (uid=? OR ?)",
		)
		.get(id, u.id, Number(can(u.role, "report")));
	if (!row) throw new ForbiddenException();
	const data = JSON.parse(String(row.snapshot));
	const gross = data.items.reduce(
		(n: number, item: { gross: number }) => n + item.gross,
		0,
	);
	return {
		...data,
		issued: row.issued,
		gross,
		variance: gross - data.discount + data.tax + data.fee - data.total,
	};
}
