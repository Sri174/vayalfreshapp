import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
import { analytics, backtest, suggestions } from "./analytics";
import { atomic } from "./database";
import { itinerary } from "./geo";
import { can } from "./identity";
import { compare, release } from "./releases";

const id = z.number().int().positive();
const text = z.string().trim().min(1).max(250);
const cmd = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("supplierOrder"),
		supplier: id,
		product: text,
		qty: id.max(100000),
		rate: id.max(100000),
	}),
	z.object({
		action: z.literal("supplierDecision"),
		id,
		status: z.enum(["Approved", "Declined", "Received"]),
	}),
	z.object({
		action: z.literal("returnStock"),
		caseId: id,
		batch: id,
		qty: id.max(500),
	}),
	z.object({
		action: z.literal("split"),
		batch: id,
		warehouse: id,
		qty: id.max(1000000),
	}),
	z.object({
		action: z.literal("deliveryCost"),
		order: id,
		cost: z.number().int().min(0).max(100000),
	}),
	z.object({ action: z.literal("consent"), marketing: z.enum(["Yes", "No"]) }),
	z.object({ action: z.literal("read"), id }),
	z.object({
		action: z.literal("announcement"),
		campaign: text,
		message: text,
	}),
	release,
	z.object({ action: z.literal("supplier"), name: text, contact: text }),
	z.object({
		action: z.literal("flag"),
		name: z.enum(["reviews", "tickets"]),
		enabled: z.enum(["Yes", "No"]),
	}),
	z.object({
		action: z.literal("reviewBatch"),
		batch: id,
		stars: id.max(5),
		comment: text,
	}),
	z.object({
		action: z.literal("bulk"),
		pins: z.string().regex(/^[1-9]\d{5}(,[1-9]\d{5}){0,99}$/),
		enabled: z.enum(["Yes", "No"]),
	}),
	z.object({
		action: z.literal("driver"),
		name: text,
		pin: z.string().regex(/^[1-9]\d{5}$/),
		available: z.enum(["Yes", "No"]),
	}),
	z.object({
		action: z.literal("approveDriver"),
		driver: id,
		status: z.enum(["Approve", "Suspend"]),
	}),
	z.object({ action: z.literal("assign"), order: id, driver: id, route: text }),
	z.object({
		action: z.literal("proof"),
		order: id,
		result: z.enum(["Delivered", "Failed"]),
		proof: text,
	}),
	z.object({
		action: z.literal("case"),
		order: id,
		kind: z.enum(["Return", "Dispute", "Partial fulfilment"]),
		reason: text,
	}),
	z.object({ action: z.literal("resolve"), id, resolution: text }),
	z.object({ action: z.literal("warehouse"), name: text }),
	z.object({
		action: z.literal("inspect"),
		batch: id,
		quality: z.enum(["Passed", "Quarantined", "Rejected"]),
		grade: z.enum(["A", "B"]),
		weight: id,
		reason: text,
	}),
	z.object({ action: z.literal("transfer"), batch: id, warehouse: id }),
	z.object({
		action: z.literal("adjust"),
		batch: id,
		kind: z.enum([
			"Damage",
			"Waste",
			"Correction in",
			"Correction out",
			"Return",
		]),
		qty: id.max(100000),
		reason: text,
	}),
	z.object({
		action: z.literal("farm"),
		name: text,
		address: text,
		village: text,
		district: text,
		state: text,
		location: text,
		details: text,
		document: text,
		harvest: z.iso.date(),
	}),
	z.object({
		action: z.literal("verify"),
		id,
		status: z.enum(["Verified", "Rejected"]),
	}),
	z.object({
		action: z.literal("purchase"),
		offer: id,
		qty: id.max(100000),
		price: id.max(100000),
		due: z.iso.date(),
	}),
	z.object({
		action: z.literal("answer"),
		id,
		status: z.enum(["Accepted", "Declined"]),
	}),
]);
export function ops(db: DatabaseSync, cookie: string, body?: unknown) {
	const u = session(db, cookie);
	const allowed = (key: string) => can(u.role, key);
	const requireRight = (key: string) => {
		if (!allowed(key)) throw new ForbiddenException();
	};
	const procure = allowed("procure");
	if (body !== undefined) {
		const parsed = cmd.safeParse(body);
		if (!parsed.success) throw new BadRequestException();
		const d = parsed.data;
		atomic(db, () => {
			switch (d.action) {
				case "supplierOrder":
					requireRight("procure");
					if (
						!db
							.prepare(
								"INSERT INTO supplier_orders(supplier,product,qty,rate,actor) SELECT id,?,?,?,? FROM suppliers WHERE id=?",
							)
							.run(d.product, d.qty, d.rate, u.id, d.supplier).changes
					)
						throw new ConflictException();
					break;
				case "supplierDecision":
					requireRight(d.status === "Received" ? "intake" : "admin");
					if (
						!db
							.prepare(
								"UPDATE supplier_orders SET status=? WHERE id=? AND status=?",
							)
							.run(
								d.status,
								d.id,
								d.status === "Received" ? "Approved" : "Requested",
							).changes
					)
						throw new ConflictException();
					if (d.status === "Received")
						db.prepare(
							"INSERT INTO offers(crop,kg,price,status) SELECT product,qty,rate,'Approved' FROM supplier_orders WHERE id=?",
						).run(d.id);
					break;
				case "returnStock": {
					requireRight("intake");
					const item = db
						.prepare(
							"SELECT lines.qty,orders.id FROM cases JOIN orders ON orders.id=cases.oid JOIN lines ON orders.id=lines.oid WHERE cases.id=? AND cases.kind='Return' AND orders.status='Delivered' AND lines.batch=?",
						)
						.get(d.caseId, d.batch);
					if (
						!item ||
						Number(item.qty) <
							d.qty +
								Number(
									db
										.prepare(
											"SELECT sum(qty) n FROM returns JOIN cases ON cases.id=caseId WHERE cases.oid=? AND batch=?",
										)
										.get(item.id, d.batch)?.n,
								)
					)
						throw new ConflictException();
					db.prepare(
						"INSERT INTO returns(caseId,batch,qty,actor) VALUES(?,?,?,?)",
					).run(d.caseId, d.batch, d.qty, u.id);
					db.prepare(
						"UPDATE context SET actor=?,reason='Returned and quarantined'",
					).run(u.id);
					db.prepare(
						"UPDATE stock SET quality='Quarantined',available=available+? WHERE id=?",
					).run(d.qty, d.batch);
					break;
				}
				case "split": {
					requireRight("intake");
					db.prepare("UPDATE context SET actor=?,reason=?").run(
						u.id,
						JSON.stringify(d),
					);
					if (
						!db
							.prepare(
								"UPDATE stock SET available=available-? WHERE id=? AND available>? AND warehouse<>? AND EXISTS(SELECT 1 FROM warehouses WHERE id=?)",
							)
							.run(d.qty, d.batch, d.qty, d.warehouse, d.warehouse).changes
					)
						throw new ConflictException();
					const child = Number(
						db
							.prepare(
								"INSERT INTO offers(crop,kg,price,status,owner,measure) SELECT crop,?,price,'Transfer',owner,measure FROM offers WHERE id=?",
							)
							.run(d.qty, d.batch).lastInsertRowid,
					);
					db.prepare(
						"INSERT INTO stock(id,available,received,rate,expires,grade,quality,warehouse) SELECT ?,?,0,rate,expires,grade,quality,? FROM stock WHERE id=?",
					).run(child, d.qty, d.warehouse, d.batch);
					db.prepare(
						"INSERT INTO catalogue SELECT ?,category,description,unit,photo,origin,discount,tax,seasonal FROM catalogue WHERE id=?",
					).run(child, d.batch);
					db.prepare(
						"INSERT INTO splits(child,parent,qty,actor) VALUES(?,?,?,?)",
					).run(child, d.batch, d.qty, u.id);
					break;
				}
				case "deliveryCost":
					requireRight("report");
					if (
						!db
							.prepare(
								"INSERT OR IGNORE INTO delivery_costs(oid,cost,staff) SELECT id,?,? FROM orders WHERE id=? AND status='Delivered'",
							)
							.run(d.cost, u.id, d.order).changes
					)
						throw new ConflictException();
					break;
				case "consent":
					db.prepare("INSERT OR REPLACE INTO preferences VALUES(?,?)").run(
						u.id,
						Number(d.marketing === "Yes"),
					);
					break;
				case "read":
					if (
						!db
							.prepare("UPDATE inbox SET seen=1 WHERE uid=? AND id=?")
							.run(u.id, d.id).changes
					)
						throw new ForbiddenException();
					break;
				case "announcement":
					requireRight("admin");
					db.prepare(
						"INSERT OR IGNORE INTO inbox(uid,message,reference) SELECT uid,?,? FROM preferences JOIN users ON uid=id WHERE marketing AND active",
					).run(d.message, `campaign-${d.campaign}`);
					break;
				case "release":
					requireRight("admin");
					if (compare(d.latest, d.minimum) < 0) throw new BadRequestException();
					db.prepare(
						"INSERT OR REPLACE INTO releases VALUES(?,?,?,?,?,?,?,?)",
					).run(
						d.platform,
						d.latest,
						d.minimum,
						d.build,
						d.notes,
						d.kind,
						d.publish,
						Number(d.enabled === "Yes"),
					);
					break;
				case "supplier":
					requireRight("admin");
					db.prepare(
						"INSERT INTO suppliers(name,contact) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET contact=excluded.contact",
					).run(d.name, d.contact);
					break;
				case "flag":
					requireRight("admin");
					db.prepare("INSERT OR REPLACE INTO flags VALUES(?,?)").run(
						d.name,
						Number(d.enabled === "Yes"),
					);
					break;
				case "bulk":
					requireRight("admin");
					for (const pin of d.pins.split(","))
						db.prepare(
							"INSERT INTO areas(pin,enabled) VALUES(?,?) ON CONFLICT(pin) DO UPDATE SET enabled=excluded.enabled",
						).run(pin, Number(d.enabled === "Yes"));
					break;
				case "reviewBatch":
					requireRight("shop");
					if (
						db.prepare("SELECT enabled FROM flags WHERE name='reviews'").get()
							?.enabled === 0 ||
						!db
							.prepare(
								"INSERT OR REPLACE INTO reviews SELECT DISTINCT uid,batch,?,? FROM orders JOIN lines ON oid=orders.id WHERE uid=? AND batch=? AND status='Delivered'",
							)
							.run(d.stars, d.comment, u.id, d.batch).changes
					)
						throw new ForbiddenException();
					break;
				case "driver":
					if (u.role !== "delivery") throw new ForbiddenException();
					db.prepare(
						"INSERT INTO drivers(uid,name,pin,available) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET verified=CASE WHEN pin=excluded.pin AND name=excluded.name THEN verified ELSE 0 END,name=excluded.name,pin=excluded.pin,available=excluded.available",
					).run(u.id, d.name, d.pin, Number(d.available === "Yes"));
					break;
				case "approveDriver":
					requireRight("coverage");
					if (
						!db
							.prepare("UPDATE drivers SET verified=? WHERE uid=?")
							.run(Number(d.status === "Approve"), d.driver).changes
					)
						throw new ConflictException();
					break;
				case "assign":
					requireRight("coverage");
					if (
						!db
							.prepare(
								"INSERT OR REPLACE INTO assignments SELECT orders.id,drivers.uid,? FROM orders JOIN drivers USING(pin) JOIN users ON drivers.uid=users.id JOIN areas USING(pin) WHERE orders.id=? AND drivers.uid=? AND verified AND available AND enabled AND active AND role='delivery' AND status IN ('Packed','Failed')",
							)
							.run(d.route, d.order, d.driver).changes
					)
						throw new ConflictException();
					db.prepare("UPDATE orders SET status='Packed' WHERE id=?").run(
						d.order,
					);
					break;
				case "proof":
					if (
						u.role !== "delivery" ||
						!db
							.prepare(
								"UPDATE orders SET status=? WHERE id=? AND status='Dispatched' AND id IN (SELECT oid FROM assignments JOIN drivers USING(uid) WHERE uid=? AND verified)",
							)
							.run(d.result, d.order, u.id).changes
					)
						throw new ForbiddenException();
					db.prepare(
						"INSERT INTO attempts(oid,driver,result,proof) VALUES(?,?,?,?)",
					).run(d.order, u.id, d.result, d.proof);
					db.prepare("INSERT INTO events(oid,status,actor) VALUES(?,?,?)").run(
						d.order,
						d.result,
						u.id,
					);
					break;
				case "case":
					requireRight("shop");
					if (
						!db
							.prepare(
								"INSERT INTO cases(oid,kind,reason) SELECT id,?,? FROM orders WHERE uid=? AND id=?",
							)
							.run(d.kind, d.reason, u.id, d.order).changes
					)
						throw new ForbiddenException();
					break;
				case "resolve":
					requireRight("support");
					if (
						!db
							.prepare(
								"UPDATE cases SET resolution=? WHERE id=? AND resolution IS NULL",
							)
							.run(d.resolution, d.id).changes
					)
						throw new ConflictException();
					break;
				case "warehouse":
					requireRight("admin");
					if (
						!db
							.prepare("INSERT OR IGNORE INTO warehouses(name) VALUES(?)")
							.run(d.name).changes
					)
						throw new ConflictException();
					break;
				case "inspect":
				case "transfer":
				case "adjust": {
					requireRight("intake");
					db.prepare("UPDATE context SET actor=?,reason=?").run(
						u.id,
						JSON.stringify(d),
					);
					const change =
						d.action === "inspect"
							? db
									.prepare("UPDATE stock SET quality=?,grade=? WHERE id=?")
									.run(d.quality, d.grade, d.batch)
							: d.action === "transfer"
								? db
										.prepare(
											"UPDATE stock SET warehouse=? WHERE id=? AND EXISTS(SELECT 1 FROM warehouses WHERE id=?)",
										)
										.run(d.warehouse, d.batch, d.warehouse)
								: (() => {
										const delta =
											d.kind === "Correction in" || d.kind === "Return"
												? d.qty
												: -d.qty;
										return db
											.prepare(
												"UPDATE stock SET available=available+? WHERE id=? AND available+? BETWEEN 0 AND 1000000",
											)
											.run(delta, d.batch, delta);
									})();
					if (!change.changes) throw new ConflictException();
					break;
				}
				case "farm":
					requireRight("offer");
					db.prepare(
						"INSERT OR REPLACE INTO farms VALUES(?,?,?,?,?,?,?,?,?,?,0)",
					).run(
						u.id,
						d.name,
						d.address,
						d.village,
						d.district,
						d.state,
						d.location,
						d.details,
						d.document,
						d.harvest,
					);
					break;
				case "verify":
					requireRight("procure");
					if (
						!db
							.prepare("UPDATE farms SET verified=? WHERE uid=?")
							.run(d.status === "Verified" ? 1 : -1, d.id).changes
					)
						throw new ConflictException();
					break;
				case "purchase":
					requireRight("procure");
					if (
						!db
							.prepare(
								"INSERT OR IGNORE INTO purchases(offer,staff,qty,price,due) SELECT id,?,?,?,? FROM offers JOIN farms ON uid=owner WHERE id=? AND kg>=? AND verified=1 AND status='Pending'",
							)
							.run(u.id, d.qty, d.price, d.due, d.offer, d.qty).changes
					)
						throw new ConflictException();
					break;
				case "answer":
					requireRight("offer");
					if (
						!db
							.prepare(
								"UPDATE purchases SET status=? WHERE id=? AND status='Requested' AND offer IN (SELECT id FROM offers WHERE owner=? AND status='Pending')",
							)
							.run(d.status, d.id, u.id).changes
					)
						throw new ConflictException();
					db.prepare(
						"UPDATE offers SET kg=p.qty,price=p.price,status=? FROM purchases p WHERE offers.id=p.offer AND p.id=?",
					).run(d.status === "Accepted" ? "Approved" : "Declined", d.id);
					break;
			}
			db.prepare("INSERT INTO history(actor,action,details) VALUES(?,?,?)").run(
				u.id,
				d.action,
				JSON.stringify(d.action === "farm" ? { uid: u.id } : d),
			);
		});
	}
	return {
		...(allowed("admin")
			? { ...analytics(db), forecastValidation: backtest(db) }
			: {}),
		suggestions: allowed("shop") ? suggestions(db, u.id) : [],
		financials: allowed("report")
			? db
					.prepare(
						"SELECT *,total-tax-deliveryCost-produceCost contribution FROM delivered ORDER BY id DESC",
					)
					.all()
			: [],
		salesByProduct: allowed("report")
			? db
					.prepare(
						"SELECT crop,unit,sum(qty) quantity,sum(qty*rate) gross,sum(qty*price) procurement FROM lines JOIN offers ON offers.id=batch JOIN delivered ON delivered.id=oid GROUP BY crop,unit",
					)
					.all()
			: [],
		statements:
			allowed("report") || allowed("offer")
				? db
						.prepare(
							"SELECT owner,crop,received,price,price*received value,offers.id batch FROM stock JOIN offers USING(id) WHERE (owner=? OR ?) AND received>0",
						)
						.all(u.id, Number(allowed("report")))
				: [],
		valuation: allowed("report")
			? db
					.prepare(
						"SELECT warehouse,quality,SUM(available*price) cost FROM stock JOIN offers USING(id) GROUP BY warehouse,quality",
					)
					.all()
			: [],
		losses: allowed("report")
			? db
					.prepare(
						"SELECT batch,crop,reason,delta,-delta*price loss,movements.created FROM movements JOIN offers ON offers.id=batch WHERE delta<0 AND json_valid(reason) AND CASE WHEN json_valid(reason) THEN json_extract(reason,'$.kind') END IN ('Waste','Damage')",
					)
					.all()
			: [],
		inbox: db
			.prepare(
				"SELECT id,message,seen,created FROM inbox WHERE uid=? ORDER BY id DESC LIMIT 200",
			)
			.all(u.id),
		preferences: db
			.prepare("SELECT marketing FROM preferences WHERE uid=?")
			.all(u.id),
		adoption: allowed("admin")
			? db.prepare("SELECT * FROM adoption ORDER BY day DESC LIMIT 100").all()
			: [],
		releases: allowed("admin")
			? db.prepare("SELECT * FROM releases ORDER BY build DESC").all()
			: [],
		overview: allowed("admin")
			? [
					db
						.prepare(
							`SELECT COUNT(*) orders,COUNT(*) FILTER(WHERE date(created,'+330 minutes')=date('now','+330 minutes')) today,COALESCE(SUM(total) FILTER(WHERE status='Delivered'),0) sales,COUNT(*) FILTER(WHERE status='Delivered') delivered,(SELECT COALESCE(SUM(price*received),0) FROM stock JOIN offers USING(id)) procurement,(SELECT COALESCE(SUM(price*available),0) FROM stock JOIN offers USING(id)) valuation,(SELECT COUNT(*) FROM stock WHERE available<=5) low,(SELECT COALESCE(-SUM(delta),0) FROM movements WHERE reason LIKE '%Waste%') waste,(SELECT COUNT(*) FROM users WHERE active AND role='customer') customers,(SELECT COUNT(*) FROM users WHERE active AND role='farmer') farmers FROM orders`,
						)
						.get() ?? {},
				]
			: [],
		suppliers: procure ? db.prepare("SELECT * FROM suppliers").all() : [],
		flags: allowed("admin") ? db.prepare("SELECT * FROM flags").all() : [],
		reviews: db
			.prepare("SELECT batch,stars,comment FROM reviews WHERE ? OR uid=?")
			.all(Number(allowed("admin")), u.id),
		drivers: allowed("dispatch")
			? db
					.prepare("SELECT * FROM drivers WHERE uid=? OR ?")
					.all(u.id, Number(allowed("coverage")))
			: [],
		routes: allowed("dispatch")
			? db
					.prepare(
						"SELECT oid,route,assignments.uid driver,status,address,pin,location FROM assignments JOIN orders ON orders.id=oid WHERE assignments.uid=? OR ?",
					)
					.all(u.id, Number(allowed("coverage")))
			: [],
		attempts: allowed("dispatch")
			? db
					.prepare("SELECT * FROM attempts WHERE driver=? OR ?")
					.all(u.id, Number(allowed("coverage")))
			: [],
		cases: db
			.prepare(
				"SELECT cases.* FROM cases JOIN orders ON orders.id=oid WHERE uid=? OR ?",
			)
			.all(u.id, Number(allowed("support"))),
		splits: allowed("intake")
			? db.prepare("SELECT * FROM splits ORDER BY child DESC").all()
			: [],
		reconciliation: allowed("intake")
			? db.prepare("SELECT * FROM reconciliation").all()
			: [],
		returns: allowed("intake")
			? db.prepare("SELECT * FROM returns ORDER BY id DESC").all()
			: [],
		itinerary:
			u.role === "delivery"
				? itinerary(
						db
							.prepare(
								"SELECT oid,location,status FROM orders JOIN assignments ON orders.id=oid WHERE assignments.uid=? ORDER BY oid LIMIT 100",
							)
							.all(u.id),
					)
				: [],
		supplierOrders:
			procure || allowed("intake")
				? db
						.prepare("SELECT * FROM supplier_orders ORDER BY id DESC LIMIT 100")
						.all()
				: [],
		warehouses: allowed("intake")
			? db.prepare("SELECT * FROM warehouses").all()
			: [],
		inventory: allowed("intake")
			? db
					.prepare(
						"SELECT stock.*,crop,available<=5 low,expires<=date('now','+2 days') expiring FROM stock JOIN offers USING(id) ORDER BY expires",
					)
					.all()
			: [],
		movements: allowed("intake")
			? db.prepare("SELECT * FROM movements ORDER BY id DESC LIMIT 200").all()
			: [],
		farms:
			procure || allowed("offer")
				? db
						.prepare(
							"SELECT farms.*,phone FROM farms JOIN users ON id=uid WHERE ? OR uid=?",
						)
						.all(Number(procure), u.id)
				: [],
		proposals: procure
			? db
					.prepare(
						"SELECT id,crop,owner,kg,price FROM offers JOIN farms ON uid=owner WHERE verified=1 AND status='Pending' AND id NOT IN (SELECT offer FROM purchases)",
					)
					.all()
			: [],
		purchases:
			procure || allowed("offer")
				? db
						.prepare(
							"SELECT p.*,crop,owner,received,received*p.price cost FROM purchases p JOIN offers o ON o.id=offer LEFT JOIN stock s ON s.id=offer WHERE ? OR owner=?",
						)
						.all(Number(procure), u.id)
				: [],
		history: allowed("admin")
			? db.prepare("SELECT * FROM history ORDER BY id DESC LIMIT 100").all()
			: [],
	};
}
