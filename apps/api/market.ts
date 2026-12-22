import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
import { atomic } from "./database";
import {
	catalog,
	customerActions,
	edit,
	preview,
	purchase,
	quote,
} from "./shop";

const id = z.number().int().positive();
const cmd = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("reduce"),
		id,
		batch: id,
		qty: z.number().int().min(0),
		reason: z.string().trim().min(1).max(200),
	}),
	z.object({
		action: z.literal("receive"),
		id,
		qty: id.max(100000),
		rate: id.max(100000),
		grade: z.enum(["A", "B"]),
		expires: z.iso.date(),
	}),
	purchase,
	preview,
	...customerActions,
	z.object({
		action: z.literal("change"),
		id,
		status: z.enum([
			"Accepted",
			"Picking",
			"Packing",
			"Packed",
			"Dispatched",
			"Delivered",
			"Cancelled",
		]),
	}),
	z.object({
		action: z.literal("settings"),
		paused: z.boolean(),
		notice: z.string().max(200),
	}),
]);
export function market(db: DatabaseSync, cookie: string, body?: unknown) {
	const u = session(db, cookie);
	const admin = ["admin", "superadmin"].includes(u.role);
	if (!admin && u.role !== "customer") throw new ForbiddenException();
	const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
	const event = (oid: number, status: string) =>
		db
			.prepare("INSERT INTO events(oid,status,actor) VALUES(?,?,?)")
			.run(oid, status, u.id);
	let summary: ReturnType<typeof quote> | undefined;
	if (body !== undefined) {
		const result = cmd.safeParse(body);
		if (!result.success) throw new BadRequestException();
		const d = result.data;
		atomic(db, () => {
			if (d.action !== "quote")
				db.prepare(
					"INSERT INTO history(actor,action,details) VALUES(?,?,?)",
				).run(
					u.id,
					d.action,
					JSON.stringify(
						d.action === "order"
							? { ref: d.ref, items: d.items }
							: ["profile", "address", "ticket", "reply", "forget"].includes(
										d.action,
									)
								? { redacted: true }
								: d,
					),
				);
			db.prepare("UPDATE context SET actor=?,reason=?").run(
				u.id,
				d.action === "change" ? d.status : d.action,
			);
			if (d.action === "reduce") {
				if (!admin) throw new ForbiddenException();
				const row = db
					.prepare(
						"SELECT qty FROM lines JOIN orders ON orders.id=oid JOIN line_prices USING(oid,batch) WHERE oid=? AND batch=? AND status IN ('Accepted','Picking','Packing') AND qty>?",
					)
					.get(d.id, d.batch, d.qty);
				if (!row) throw new ConflictException();
				const before = Number(row.qty);
				db.prepare(
					"INSERT INTO reductions(oid,batch,previous,fulfilled,reason,actor) VALUES(?,?,?,?,?,?)",
				).run(d.id, d.batch, before, d.qty, d.reason, u.id);
				db.prepare("UPDATE stock SET available=available+? WHERE id=?").run(
					before - d.qty,
					d.batch,
				);
				db.prepare("UPDATE lines SET qty=? WHERE oid=? AND batch=?").run(
					d.qty,
					d.id,
					d.batch,
				);
				const sums = db
					.prepare(
						"WITH prices AS (SELECT qty*rate gross,(qty*rate*discount+50)/100 off,tax FROM lines JOIN line_prices USING(oid,batch) WHERE oid=?) SELECT sum(gross-off+((gross-off)*tax+50)/100) net,sum(off) discount,sum(((gross-off)*tax+50)/100) tax FROM prices",
					)
					.get(d.id);
				if (
					!sums ||
					!Number(
						db.prepare("SELECT sum(qty) n FROM lines WHERE oid=?").get(d.id)?.n,
					)
				)
					throw new ConflictException();
				db.prepare(
					"UPDATE orders SET total=fee+?,tax=?,discount=? WHERE id=?",
				).run(sums.net, sums.tax, sums.discount, d.id);
				event(
					d.id,
					`Partial fulfilment · batch ${d.batch} reduced to ${d.qty}`,
				);
				return;
			}
			if (d.action === "quote") {
				summary = quote(db, d, today);
				return;
			}
			if (d.action === "order") {
				if (admin) throw new ForbiddenException();
				if (
					db
						.prepare("SELECT id FROM orders WHERE uid=? AND ref=?")
						.get(u.id, d.ref)
				)
					return;
				if (
					db.prepare("SELECT paused FROM settings").get()?.paused ||
					!db.prepare("SELECT enabled FROM areas WHERE pin=?").get(d.pin)
						?.enabled
				)
					throw new ConflictException();
				if (new Set(d.items.map((x) => x.id)).size !== d.items.length)
					throw new BadRequestException();
				const q = quote(db, d, today);
				if (d.expected !== undefined && d.expected !== q.total)
					throw new ConflictException();
				const oid = Number(
					db
						.prepare("INSERT INTO orders(uid,address,pin,ref) VALUES(?,?,?,?)")
						.run(u.id, d.address, d.pin, d.ref).lastInsertRowid,
				);
				for (const item of q.lines) {
					const row = db
						.prepare(
							"UPDATE stock SET available=available-? WHERE id=? AND available>=? AND expires>=? RETURNING rate",
						)
						.get(item.qty, item.id, item.qty, today);
					if (!row) throw new ConflictException();
					db.prepare("INSERT INTO lines VALUES(?,?,?,?,?)").run(
						oid,
						item.id,
						item.qty,
						row.rate,
						item.unit,
					);
				}
				db.prepare(
					"UPDATE orders SET total=?,fee=?,tax=?,discount=?,slot=?,coupon=?,location=? WHERE id=?",
				).run(
					q.total,
					q.fee,
					q.tax,
					q.discount,
					d.slot,
					d.coupon,
					d.location,
					oid,
				);
				for (const item of q.lines)
					db.prepare("INSERT INTO line_prices VALUES(?,?,?,?)").run(
						oid,
						item.id,
						item.discount,
						item.tax,
					);
				db.prepare("DELETE FROM carts WHERE uid=?").run(u.id);
				event(oid, "Received");
			} else if (d.action === "change") {
				const order = db
					.prepare("SELECT uid,status FROM orders WHERE id=?")
					.get(d.id);
				if (
					!order ||
					(!admin && (order.uid !== u.id || d.status !== "Cancelled"))
				)
					throw new ForbiddenException();
				const previous = {
					Accepted: "Received",
					Picking: "Accepted",
					Packing: "Picking",
					Packed: "Packing",
					Dispatched: "Packed",
					Delivered: "Dispatched",
					Cancelled: "Received",
				};
				if (
					d.status === "Delivered" &&
					db.prepare("SELECT 1 FROM assignments WHERE oid=?").get(d.id)
				)
					throw new ConflictException();
				if (previous[d.status] !== order.status) throw new ConflictException();
				if (d.status === "Cancelled")
					db.prepare(
						"UPDATE stock SET available=available+lines.qty FROM lines WHERE stock.id=lines.batch AND lines.oid=?",
					).run(d.id);
				else if (
					d.status !== "Delivered" &&
					db
						.prepare(
							"SELECT 1 FROM lines JOIN stock ON stock.id=batch WHERE oid=? AND (expires<? OR quality<>'Passed')",
						)
						.get(d.id, today)
				)
					throw new ConflictException();
				db.prepare("UPDATE orders SET status=? WHERE id=?").run(d.status, d.id);
				event(d.id, d.status);
			} else if (d.action !== "settings" && d.action !== "receive")
				edit(db, u.id, admin, d);
			else if (!admin) throw new ForbiddenException();
			else if (d.action === "settings")
				db.prepare("UPDATE settings SET paused=?,notice=?").run(
					Number(d.paused),
					d.notice,
				);
			else if (
				d.expires < today ||
				!db
					.prepare(
						"INSERT OR IGNORE INTO stock(id,available,received,rate,expires,grade) SELECT id,?,?,?,?,? FROM offers WHERE id=? AND status='Approved' AND kg>=?",
					)
					.run(d.qty, d.qty, d.rate, d.expires, d.grade, d.id, d.qty).changes
			)
				throw new ConflictException();
		});
	}
	const orders = db
		.prepare(
			"SELECT orders.*,users.phone,(SELECT group_concat('Batch #'||batch||' '||crop||' '||qty||' '||unit) FROM lines JOIN offers ON offers.id=batch WHERE oid=orders.id) items FROM orders JOIN users ON users.id=uid WHERE ? OR uid=? ORDER BY orders.id DESC",
		)
		.all(Number(admin), u.id);
	return {
		orders,
		settings: db.prepare("SELECT * FROM settings").get(),
		coupons: db
			.prepare("SELECT * FROM coupons WHERE ? OR (enabled AND expires>=?)")
			.all(Number(admin), today),
		stock: catalog(db, today, admin),
		summary,
		cart: db.prepare("SELECT batch,qty FROM carts WHERE uid=?").all(u.id),
		profile: db.prepare("SELECT name FROM profiles WHERE uid=?").get(u.id),
		addresses: db.prepare("SELECT * FROM addresses WHERE uid=?").all(u.id),
		saved: db
			.prepare("SELECT batch FROM saved WHERE uid=?")
			.all(u.id)
			.map((x) => x.batch),
		zones: db.prepare("SELECT * FROM areas WHERE enabled=1").all(),
		tickets: db
			.prepare("SELECT * FROM tickets WHERE ? OR uid=? ORDER BY id DESC")
			.all(Number(admin), u.id),
		incoming: admin
			? db
					.prepare(
						"SELECT id,crop,measure,kg,price FROM offers WHERE status='Approved' AND id NOT IN (SELECT id FROM stock)",
					)
					.all()
			: [],
		reports: admin
			? db
					.prepare(
						"SELECT crop,unit, sum(qty) sold,sum(qty*rate) sales,sum(qty*price) cost FROM lines JOIN orders ON orders.id=oid JOIN offers ON offers.id=batch WHERE orders.status='Delivered' GROUP BY crop,unit",
					)
					.all()
			: [],
		events: db
			.prepare(
				"SELECT events.* FROM events JOIN orders ON orders.id=oid WHERE ? OR uid=? ORDER BY events.id DESC LIMIT 20",
			)
			.all(Number(admin), u.id),
	};
}
