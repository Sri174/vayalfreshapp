import type { DatabaseSync } from "node:sqlite";
import { ForbiddenException } from "@nestjs/common";
import { session } from "./accounts";
import { can } from "./identity";
export function work(db: DatabaseSync, cookie: string) {
	const u = session(db, cookie);
	if (["customer", "farmer"].includes(u.role)) throw new ForbiddenException();
	const result: Record<string, unknown[]> = {};
	if (can(u.role, "procure"))
		result.Offers = db
			.prepare(
				"SELECT id,crop,kg,price,status FROM offers ORDER BY id DESC LIMIT 100",
			)
			.all();
	if (can(u.role, "intake"))
		result.Batches = db
			.prepare(
				"SELECT crop,available,grade,expires FROM stock JOIN offers USING(id) ORDER BY expires LIMIT 100",
			)
			.all();
	if (can(u.role, "dispatch"))
		result.Deliveries = db
			.prepare(
				"SELECT id,address,pin,status FROM orders LEFT JOIN assignments ON oid=id WHERE (assignments.uid=? OR ?) AND status IN ('Packed','Dispatched') LIMIT 100",
			)
			.all(u.id, Number(u.role !== "delivery"));
	if (can(u.role, "support"))
		result.Orders = db
			.prepare(
				"SELECT id,status,created FROM orders ORDER BY id DESC LIMIT 100",
			)
			.all();
	if (can(u.role, "coverage"))
		result.Areas = db.prepare("SELECT pin,enabled FROM areas LIMIT 100").all();
	if (can(u.role, "report"))
		result.Sales = db
			.prepare(
				"SELECT date(created) day,SUM(total) gross FROM orders WHERE status='Delivered' GROUP BY day ORDER BY day DESC LIMIT 100",
			)
			.all();
	return result;
}
