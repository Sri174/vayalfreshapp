import { sms } from "./identity";

const gateway = sms.send;
let code = "";
sms.send = async (_, value) => {
	code = value;
};

import test from "node:test";
import request from "supertest";
import { create } from "./main";

process.env.VAYAL_DB = ":memory:";
test("public routes", async () => {
	const app = await create();
	try {
		await app.init();
		const api = request(app.getHttpServer());
		await api.get("/health/live").expect(200, { ok: true });
		await api.get("/docs-json").expect(200);
		await api.get("/areas/000000").expect(400, { status: 400 });
		if (process.env.INTEGRATION) {
			await api.get("/health/ready").expect(200);
			await api.get("/areas/641001").expect(200);
		}
	} finally {
		await app.close();
	}
});
test("farmer to admin workflow", async () => {
	process.env.VAYAL_DB = ":memory:";
	process.env.ADMIN_KEY = "test-admin";
	process.env.FARMER_KEY = "test-farmer";
	const app = await create();
	try {
		await app.init();
		const api = request(app.getHttpServer());
		const register = async (role: string, phone: string) => {
			await api
				.post("/challenge")
				.set("x-vayal", "1")
				.send({ phone, purpose: "register" })
				.expect(201);
			const r = await api
				.post("/account")
				.set("x-vayal", "1")
				.send({
					action: "register",
					code,
					phone,
					role,
					password: "test-account-secret",
					key: `test-${role}`,
				})
				.expect(201);
			return r.headers["set-cookie"][0].split(";")[0];
		};
		const cookies: Record<string, string> = {
			farmer: await register("farmer", "9000000001"),
			admin: await register("admin", "9000000002"),
		};
		const post = (role: string, body: object) =>
			api
				.post(`/portal/${role}`)
				.set("x-vayal", "1")
				.set("Cookie", cookies[role])
				.send(body);
		await api.get("/portal/admin").set("Cookie", cookies.farmer).expect(403);
		await post("farmer", {
			action: "area",
			pin: "641001",
			enabled: true,
		}).expect(403);
		await post("farmer", {
			action: "offer",
			crop: "Beans",
			kg: 25,
			price: 50,
		}).expect(201);
		await api
			.get("/portal/farmer")
			.set("Cookie", await register("farmer", "9000000003"))
			.expect(200, { offers: [], areas: [] });
		await post("admin", { action: "review", id: 1, status: "Approved" }).expect(
			201,
		);
		await api
			.get("/portal/farmer")
			.set("Cookie", cookies.farmer)
			.expect(/Approved/);
		await post("admin", {
			action: "area",
			pin: "641001",
			enabled: true,
		}).expect(201);
		await api.get("/areas/641001").expect(200, { available: true });
		const customer = await register("customer", "9000000006");
		const act = (cookie: string, d: object) =>
			api.post("/market-api").set("Cookie", cookie).set("x-vayal", "1").send(d);
		const intake = {
			action: "receive",
			id: 1,
			qty: 25,
			rate: 60,
			grade: "A",
			expires: "2099-01-01",
		};
		await act(customer, intake).expect(403);
		await act(cookies.admin, intake).expect(201);
		await act(cookies.admin, intake).expect(409);
		const order = {
			action: "order",
			address: "Test street 42",
			pin: "641001",
			items: [{ id: 1, qty: 2 }],
			ref: crypto.randomUUID(),
		};
		await act(customer, {
			...order,
			items: [...order.items, { id: 42, qty: 4 }],
		}).expect(409);
		const placed = await act(customer, order).expect(201);
		assert.equal(placed.body.stock[0].available, 23);
		assert.equal(placed.body.orders[0].total, 120);
		assert.equal((await act(customer, order)).body.orders.length, 1);
		const change = (status: string) => ({ action: "change", status, id: 1 });
		await act(customer, change("Delivered")).expect(403);
		await act(cookies.admin, change("Delivered")).expect(409);
		for (const status of [
			"Accepted",
			"Picking",
			"Packing",
			"Packed",
			"Dispatched",
			"Delivered",
		])
			await act(cookies.admin, change(status)).expect(201);
		await act(customer, { ...order, ref: crypto.randomUUID() }).expect(201);
		const cancelled = await act(customer, {
			...change("Cancelled"),
			id: 2,
		}).expect(201);
		assert.equal(cancelled.body.stock[0].available, 23);
		const listing = {
			action: "product",
			id: 1,
			category: "Greens",
			description: "Fresh",
			unit: "kg",
			origin: "",
			photo: "",
			tax: 5,
			discount: 10,
			seasonal: true,
		};
		await act(customer, listing).expect(403);
		await act(cookies.admin, listing).expect(201);
		await act(cookies.admin, {
			action: "zone",
			pin: "641001",
			fee: 15,
			slot: "AM|PM",
		}).expect(201);
		const basket = { ...order, action: "quote", slot: "AM" };
		const review = await act(customer, basket).expect(201);
		assert.equal(review.body.summary.total, 128);
		await act(cookies.admin, {
			action: "coupon",
			code: "TEST",
			percent: 20,
			expires: "2099-01-01",
			enabled: "Yes",
		}).expect(201);
		assert.equal(
			(await act(customer, { ...basket, coupon: "test" })).body.summary.total,
			116,
		);
		await act(customer, { ...basket, coupon: "missing" }).expect(409);
		await act(customer, { ...basket, slot: "invalid" }).expect(409);
		await act(customer, {
			...order,
			slot: "AM",
			expected: 1,
			ref: crypto.randomUUID(),
		}).expect(409);
		await act(customer, {
			action: "address",
			address: "42 Test Lane",
			pin: "641001",
		}).expect(201);
		const saved = await act(customer, { action: "save", id: 1 }).expect(201);
		assert.equal(saved.body.addresses.length, 1);
		const results = await Promise.all(
			[1, 2].map(() =>
				act(customer, {
					...order,
					items: [{ id: 1, qty: 20 }],
					slot: "AM",
					ref: crypto.randomUUID(),
				}),
			),
		);
		assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
		assert.deepEqual(saved.body.saved, [1]);
		const other = await register("customer", "9000000050");
		assert.deepEqual(
			(await api.get("/market-api").set("Cookie", other)).body.addresses,
			[],
		);
	} finally {
		await app.close();
	}
});

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { atomic, open, restore, snapshot, version } from "./database";

test("upgrade, rollback, backup and recovery", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vayal-"));
	const path = join(dir, "test.sqlite");
	const old = new DatabaseSync(path);
	old.exec(
		"CREATE TABLE areas(pin TEXT PRIMARY KEY,enabled INTEGER); INSERT INTO areas VALUES('641001',1)",
	);
	old.close();
	const db = open(path);
	assert.throws(() =>
		atomic(db, () => {
			db.exec("DELETE FROM areas");
			throw Error();
		}),
	);
	const copy = join(dir, "copy.sqlite");
	await snapshot(db, copy);
	db.close();
	assert.throws(() => restore(copy, path));
	const target = join(dir, "restored.sqlite");
	restore(copy, target);
	const restored = open(target);
	assert.ok(version(restored) >= 1);
	assert.equal(restored.prepare("SELECT enabled FROM areas").get()?.enabled, 1);
	restored.close();
});

test("account rotation, revocation and role protection", async () => {
	const app = await create();
	try {
		await app.init();
		const api = request(app.getHttpServer());
		const auth = (action: string, cookie = "", role = "customer") =>
			api.post("/account").set("Cookie", cookie).set("x-vayal", "1").send({
				action,
				phone: "9000000004",
				code,
				password: "my-local-password",
				role,
			});
		await api
			.post("/challenge")
			.set("x-vayal", "1")
			.send({ phone: "9000000004", purpose: "register" })
			.expect(201);
		await auth("register", "", "admin").expect(403);
		const first = (await auth("register").expect(201)).headers[
			"set-cookie"
		][1].split(";")[0];
		await api.get("/portal/customer").set("Cookie", first).expect(403);
		const rotated = (await auth("rotate", first).expect(201)).headers[
			"set-cookie"
		][1].split(";")[0];
		await auth("rotate", first).expect(403);
		await auth("revoke", rotated).expect(201);
		await auth("rotate", rotated).expect(403);
		await auth("login").expect(403);
	} finally {
		await app.close();
	}
});

import { account, session } from "./accounts";
import { challenge, consume, roles } from "./identity";
import { security } from "./security";
import { work } from "./work";

test("challenge delivery limits, expiration, purpose and replay", async () => {
	const db = open(":memory:");
	try {
		const phone = "9888888888";
		const send = () => challenge(db, { phone, purpose: "login" }, "local");
		await send();
		await assert.rejects(send(), { status: 429 });
		assert.throws(() => consume(db, phone, "reset", code));
		for (let i = 0; i < 5; i++)
			assert.throws(() => consume(db, phone, "login", "000000"));
		assert.throws(() => consume(db, phone, "login", code));
		db.exec("DELETE FROM sends");
		await send();
		db.exec("UPDATE otp SET expires=1");
		assert.throws(() => consume(db, phone, "login", code));
		db.exec("DELETE FROM sends");
		await send();
		consume(db, phone, "login", code);
		assert.throws(() => consume(db, phone, "login", code));
	} finally {
		db.close();
	}
});
test("device isolation, password recovery, staff roles and deactivation", async () => {
	const db = open(":memory:");
	try {
		const phone = "9888888881";
		const password = "example-passphrase";
		const sign = async (action: string, pw = password) => {
			db.exec("DELETE FROM sends");
			await challenge(db, { phone, purpose: action }, "local");
			const issued = await account(
				db,
				{ action, password: pw, phone, code },
				"",
			);
			return `vf=${issued.token}`;
		};
		const first = await sign("register");
		const second = await sign("login");
		const info = security(db, second);
		if (!info.sessions) throw Error();
		assert.equal(info.sessions.length, 2);
		security(db, second, {
			action: "end",
			sid: info.sessions.find((x) => !x.current)?.sid,
		});
		assert.throws(() => session(db, first));
		await sign("reset", "replacement-secret");
		assert.throws(() => session(db, second));
		await assert.rejects(sign("login"));
		const customer = await sign("login", "replacement-secret");
		assert.throws(() =>
			security(db, customer, {
				action: "staff",
				id: 1,
				role: "superadmin",
				active: true,
			}),
		);
		process.env.SUPERADMIN_KEY = "local-test";
		await challenge(db, { phone: "9888888882", purpose: "register" }, "local");
		const root =
			"vf=" +
			(
				await account(
					db,
					{
						phone: "9888888882",
						action: "register",
						password,
						code,
						role: "superadmin",
						key: "local-test",
					},
					"",
				)
			).token;
		const matrix: Record<string, string[]> = {
			procurement: ["Offers"],
			warehouse: ["Batches"],
			delivery: ["Deliveries"],
			finance: ["Sales"],
			operations: ["Offers", "Batches", "Deliveries", "Areas"],
			support: ["Orders"],
			admin: ["Offers", "Batches", "Deliveries", "Orders", "Areas", "Sales"],
			superadmin: [
				"Offers",
				"Batches",
				"Deliveries",
				"Orders",
				"Areas",
				"Sales",
			],
		};
		for (const role of roles) {
			security(db, root, { action: "staff", id: 1, role, active: true });
			assert.throws(() => session(db, customer));
			db.exec("DELETE FROM audit WHERE event='attempt'");
			const cookie = await sign("login", "replacement-secret");
			if (matrix[role])
				assert.deepEqual(Object.keys(work(db, cookie)), matrix[role]);
			else assert.throws(() => work(db, cookie));
		}
		security(db, root, {
			action: "staff",
			id: 1,
			role: "customer",
			active: false,
		});
		await assert.rejects(sign("login", "replacement-secret"));
	} finally {
		db.close();
	}
});

test("gateway request contract and rejected deliveries", async (t) => {
	const saved = { ...process.env };
	const db = open(":memory:");
	try {
		process.env.SMS_URL = "https://example.invalid/send";
		process.env.SMS_TOKEN = "fixture";
		const phone = "9000000010";
		let accepted = true;
		t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
			assert.equal(url.protocol, "https:");
			assert.equal(init.redirect, "error");
			const body = JSON.parse(String(init.body));
			assert.equal(body.to, `+91${phone}`);
			assert.equal(body.purpose, "login");
			assert.match(body.code, /^[0-9]{6}$/);
			return Response.json({ accepted });
		});
		t.mock.method(sms, "send", gateway);
		await challenge(db, { phone, purpose: "login" }, "local");
		db.exec("DELETE FROM sends");
		accepted = false;
		await assert.rejects(challenge(db, { phone, purpose: "login" }, "local"), {
			status: 503,
		});
		assert.equal(db.prepare("SELECT 1 FROM otp").get(), undefined);
		process.env.SMS_URL = "http://example.invalid";
		await assert.rejects(gateway(phone, "123456", "login"));
	} finally {
		process.env = saved;
		db.close();
	}
});
test("lockout, cookie separation and self deactivation", async () => {
	const db = open(":memory:");
	try {
		const phone = "9000000011";
		await challenge(db, { phone, purpose: "register" }, "local");
		const form = {
			phone,
			password: "correct-password",
			action: "register",
			code,
		};
		const issued = await account(db, form, "");
		const cookie = `vf=${issued.token}`;
		await assert.rejects(account(db, { action: "rotate" }, cookie));
		for (let i = 0; i < 9; i++)
			await assert.rejects(account(db, { ...form, action: "login" }, ""), {
				status: 403,
			});
		await assert.rejects(account(db, { ...form, action: "login" }, ""), {
			status: 429,
		});
		db.exec("UPDATE sessions SET expires=expires-1000000");
		assert.throws(() => session(db, cookie));
		const next = await account(
			db,
			{ action: "rotate" },
			`vfr=${issued.refresh}`,
		);
		security(db, `vf=${next.token}`, { action: "deactivate" });
		await assert.rejects(
			account(db, { action: "rotate" }, `vfr=${next.refresh}`),
		);
	} finally {
		db.close();
	}
});
test("test OTP isolated from production, remote peers and main database", async () => {
	const saved = { ...process.env };
	const db = open(":memory:");
	try {
		process.env.VAYAL_TEST_OTP = "1";
		process.env.NODE_ENV = "development";
		const phone = "9000000044";
		const send = (ip = "127.0.0.1") =>
			challenge(db, { phone, purpose: "register" }, ip);
		await assert.rejects(send());
		process.env.VAYAL_DB = "vayal-local.sqlite";
		await assert.rejects(send("192.168.1.2"));
		process.env.NODE_ENV = "production";
		await assert.rejects(send());
		process.env.NODE_ENV = "development";
		await send();
		assert.throws(() => consume(db, phone, "register", "123456"));
		consume(db, phone, "register", "246810");
		assert.throws(() => consume(db, phone, "register", "246810"));
	} finally {
		db.close();
		process.env = saved;
	}
});

import { createHash } from "node:crypto";
import { ops } from "./ops";

function fixture() {
	const db = open(":memory:");
	const cookies: Record<string, string> = {};
	for (const [index, role] of [
		"farmer",
		"admin",
		"customer",
		"delivery",
		"finance",
		"warehouse",
	].entries()) {
		const token = String(index + 1).repeat(64);
		cookies[role] = `vf=${token}`;
		db.prepare(
			"INSERT INTO users(id,phone,role,salt,digest) VALUES(?,?,?,?,?)",
		).run(index + 1, String(index), role, "a", "b");
		db.prepare("INSERT INTO sessions(token,uid,expires) VALUES(?,?,?)").run(
			createHash("sha256").update(token).digest("hex"),
			index + 1,
			Date.now() + 28800000,
		);
	}
	return { db, ...cookies } as {
		db: DatabaseSync;
		admin: string;
		farmer: string;
		customer: string;
		delivery: string;
		finance: string;
		warehouse: string;
	};
}
test("farm verification, negotiated procurement and immutable audit", () => {
	const { db, farmer, admin, customer } = fixture();
	try {
		db.exec("INSERT INTO offers(crop,owner,kg,price) VALUES('Carrot',1,20,40)");
		ops(db, farmer, {
			action: "farm",
			name: "Test",
			address: "A",
			village: "B",
			district: "C",
			state: "D",
			location: "E",
			details: "F",
			document: "Ref",
			harvest: "2030-01-01",
		});
		const request = {
			action: "purchase",
			offer: 1,
			qty: 14,
			price: 38,
			due: "2030-01-02",
		};
		assert.throws(() => ops(db, admin, request));
		ops(db, admin, { action: "verify", id: 1, status: "Verified" });
		ops(db, admin, request);
		assert.throws(() =>
			ops(db, customer, { action: "answer", id: 1, status: "Accepted" }),
		);
		ops(db, farmer, { action: "answer", id: 1, status: "Accepted" });
		assert.equal(
			db.prepare("SELECT kg*price cost FROM offers").get()?.cost,
			532,
		);
		assert.throws(() => db.exec("DELETE FROM history"));
	} finally {
		db.close();
	}
});
test("warehouse transfer, rejected lots, damage and movement trace", () => {
	const { db, warehouse, admin, customer } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,kg,price) VALUES(1,'Beans',10,20); INSERT INTO stock(id,available,received,expires) VALUES(1,10,10,'2099-12-31')",
		);
		ops(db, admin, { action: "warehouse", name: "West" });
		ops(db, warehouse, { action: "transfer", batch: 1, warehouse: 2 });
		const d = {
			action: "adjust",
			batch: 1,
			kind: "Waste",
			qty: 3,
			reason: "Spoilage",
		};
		assert.throws(() => ops(db, customer, d));
		ops(db, warehouse, d);
		assert.throws(() => ops(db, warehouse, { ...d, qty: 10 }));
		const result = ops(db, warehouse, {
			action: "inspect",
			batch: 1,
			quality: "Rejected",
			grade: "B",
			reason: "Damage",
			weight: 7,
		});
		assert.equal(result.movements.length, 4);
		assert.equal(result.inventory[0].available, 7);
		assert.equal(result.inventory[0].warehouse, 2);
		assert.equal(catalog(db, "2026-01-01").length, 0);
	} finally {
		db.close();
	}
});

import { catalog } from "./shop";

test("delivery zone, verification, assignment, proof and dispute", () => {
	const { db, delivery, customer, admin } = fixture();
	try {
		db.exec(
			"INSERT INTO orders(uid,pin,status) VALUES(3,'641001','Packed');INSERT INTO areas(pin,enabled) VALUES('641001',1)",
		);
		ops(db, delivery, {
			action: "driver",
			name: "Test",
			pin: "641001",
			available: "Yes",
		});
		const assign = { action: "assign", driver: 4, order: 1, route: "North" };
		assert.throws(() => ops(db, admin, assign));
		ops(db, admin, { action: "approveDriver", driver: 4, status: "Approve" });
		ops(db, admin, assign);
		db.exec("UPDATE orders SET status='Dispatched'");
		const proof = {
			action: "proof",
			order: 1,
			result: "Delivered",
			proof: "Receipt reference",
		};
		assert.throws(() => ops(db, customer, proof));
		assert.equal(ops(db, delivery, proof).attempts.length, 1);
		assert.throws(() => ops(db, delivery, proof));
		ops(db, customer, {
			action: "case",
			order: 1,
			kind: "Return",
			reason: "Damaged",
		});
		assert.equal(
			ops(db, admin, { action: "resolve", id: 1, resolution: "Accepted" })
				.cases[0].resolution,
			"Accepted",
		);
	} finally {
		db.close();
	}
});
test("admin reporting, permissions, flags and bulk coverage", () => {
	const { db, admin, customer } = fixture();
	try {
		const bulk = { action: "bulk", pins: "641001,641002", enabled: "Yes" };
		assert.throws(() => ops(db, customer, bulk));
		ops(db, admin, bulk);
		assert.equal(db.prepare("SELECT count(*) n FROM areas").get()?.n, 2);
		assert.equal(ops(db, customer).overview.length, 0);
		assert.equal(
			ops(db, admin, { action: "flag", name: "tickets", enabled: "No" })
				.overview[0].customers,
			1,
		);
		assert.throws(() =>
			ops(db, customer, {
				action: "reviewBatch",
				batch: 1,
				stars: 5,
				comment: "test",
			}),
		);
	} finally {
		db.close();
	}
});

import { checkRelease } from "./releases";

test("release scheduling, numeric comparison, minimum and announcements", () => {
	const { db, admin } = fixture();
	try {
		const d = {
			action: "release",
			platform: "shop",
			latest: "1.10.0",
			minimum: "1.1.0",
			notes: "New",
			enabled: "Yes",
			publish: "2021-01-01",
			build: 1,
		};
		const check = (v = "1.2.0") => checkRelease(db, "shop", v).kind;
		for (const kind of [
			"Optional",
			"Recommended",
			"Mandatory",
			"Maintenance",
		]) {
			ops(db, admin, { ...d, kind });
			assert.equal(check(), kind);
		}
		ops(db, admin, { ...d, kind: "Optional" });
		assert.equal(check("1.0.9"), "Mandatory");
		assert.equal(check("1.10.0"), "Current");
		ops(db, admin, { ...d, kind: "Optional", publish: "2099-01-01" });
		assert.equal(check(), "Current");
		ops(db, admin, { ...d, kind: "Optional", enabled: "No" });
		assert.equal(check(), "Current");
	} finally {
		db.close();
	}
});
test("inbox consent, duplicate suppression and ownership", () => {
	const { db, customer, admin } = fixture();
	try {
		const msg = { action: "announcement", campaign: "June", message: "Test" };
		ops(db, admin, msg);
		assert.equal(ops(db, customer).inbox.length, 1);
		ops(db, customer, { action: "consent", marketing: "Yes" });
		ops(db, admin, msg);
		ops(db, admin, msg);
		const rows = ops(db, customer).inbox;
		assert.equal(rows.length, 2);
		assert.throws(() => ops(db, admin, { action: "read", id: rows[0].id }));
		assert.equal(
			ops(db, customer, { action: "read", id: rows[0].id }).inbox[0].seen,
			1,
		);
	} finally {
		db.close();
	}
});
test("financial reports use delivered lines, costs and access controls", () => {
	const { db, finance, customer, farmer } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,owner,kg,price) VALUES(1,'Beans',1,10,20);INSERT INTO stock(id,available,received) VALUES(1,8,10);INSERT INTO orders(id,status,total,tax) VALUES(1,'Delivered',105,5);INSERT INTO lines(oid,batch,qty,rate) VALUES(1,1,2,50)",
		);
		const d = { action: "deliveryCost", order: 1, cost: 10 };
		assert.throws(() => ops(db, customer, d));
		assert.equal(ops(db, finance, d).financials[0].contribution, 50);
		assert.throws(() => ops(db, finance, d));
		assert.equal(ops(db, customer).financials.length, 0);
		assert.equal(ops(db, farmer).statements[0].value, 200);
	} finally {
		db.close();
	}
});

import { analytics } from "./analytics";

test("advisory forecast waits for data and leaves stock unchanged", () => {
	const { db, customer } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,kg,price) VALUES(1,'Beans',10,10);INSERT INTO stock(id,available,quality,expires) VALUES(1,1,'Passed','2099-01-01')",
		);
		for (let i = 1; i <= 4; i++) {
			db.prepare(
				"INSERT INTO orders(id,uid,status) VALUES(?,3,'Delivered')",
			).run(i);
			db.prepare("INSERT INTO lines(oid,batch,qty,rate) VALUES(?,1,4,20)").run(
				i,
			);
			if (i < 4) assert.equal(analytics(db).demand[0].suggestedPurchase, null);
		}
		assert.equal(analytics(db).demand[0].suggestedPurchase, 3);
		assert.equal(analytics(db).demand[0].stock, 1);
		assert.equal(ops(db, customer).demand, undefined);
	} finally {
		db.close();
	}
});

import { market } from "./market";

test("FEFO, FIFO and manual allocation respect unit and sale date", () => {
	const { db, customer, admin } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(crop,kg,price,measure) VALUES('Beans',2,5,'pack'),('Beans',4,5,'pack');INSERT INTO stock(id,available,expires,rate) VALUES(1,2,'2099-01-02',10),(2,4,'2099-01-01',10);INSERT INTO areas(pin,enabled) VALUES('641001',1)",
		);
		const basket = {
			action: "quote",
			items: [{ id: 1, qty: 1 }],
			pin: "641001",
		};
		assert.throws(() => market(db, customer, basket));
		market(db, admin, { action: "allocation", rule: "FIFO" });
		assert.equal(market(db, customer, basket).summary?.lines[0].unit, "pack");
		assert.throws(() =>
			market(db, customer, { ...basket, items: [{ id: 2, qty: 1 }] }),
		);
		market(db, admin, { action: "allocation", rule: "Manual" });
		assert.equal(
			market(db, customer, { ...basket, items: [{ id: 2, qty: 1 }] }).summary
				?.total,
			10,
		);
	} finally {
		db.close();
	}
});
test("saved basket, reduced dispatch cost and stock release", () => {
	const { db, customer, admin } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(crop,kg,price) VALUES('Tomato',10,10);INSERT INTO stock(id,available,expires,rate) VALUES(1,10,'2099-01-02',20);INSERT INTO areas(pin,enabled) VALUES('641001',1)",
		);
		const items = [{ id: 1, qty: 4 }];
		assert.equal(
			market(db, customer, { action: "cart", items }).cart.length,
			1,
		);
		assert.equal(
			market(db, customer, {
				action: "order",
				items,
				pin: "641001",
				ref: crypto.randomUUID(),
				address: "Example lane",
			}).cart.length,
			0,
		);
		market(db, admin, { action: "change", id: 1, status: "Accepted" });
		const d = {
			action: "reduce",
			id: 1,
			batch: 1,
			qty: 2,
			reason: "Customer agreed",
		};
		const changed = market(db, admin, d);
		assert.equal(changed.stock[0].available, 8);
		assert.equal(changed.orders[0].total, 40);
		assert.throws(() => market(db, admin, { ...d, qty: 0 }));
		assert.equal(market(db, customer).stock[0].available, 8);
	} finally {
		db.close();
	}
});

import { validateRuntime } from "./runtime";

test("production denies local data and protects service metrics", async () => {
	const env = {
		NODE_ENV: "production",
		VAYAL_DB: "deployment.sqlite",
		VAYAL_VAULT_KEY: "1".repeat(64),
		METRICS_KEY: "2".repeat(64),
	};
	validateRuntime(env);
	for (const bad of [
		{ VAYAL_TEST_OTP: "1" },
		{ VAYAL_DB: "vayal-local.sqlite" },
		{ METRICS_KEY: "" },
	])
		assert.throws(() => validateRuntime({ ...env, ...bad }));
	const saved = process.env.METRICS_KEY;
	process.env.METRICS_KEY = env.METRICS_KEY;
	const app = await create();
	try {
		await app.init();
		const r = request(app.getHttpServer());
		await r.get("/metrics").expect(403);
		await r.get("/health/ready").expect(200);
		await r
			.get("/metrics")
			.set("Authorization", `Bearer ${env.METRICS_KEY}`)
			.expect(/vayal_requests_total 1/);
	} finally {
		await app.close();
		if (saved) process.env.METRICS_KEY = saved;
		else delete process.env.METRICS_KEY;
	}
});

import { authorizeInvite, invite } from "./invite";

test("single use enrollment binds phone and role, supersedes prior invitations and expires", () => {
	const db = open(":memory:");
	try {
		const phone = "9000000077";
		const old = invite(db, "admin", phone);
		const current = invite(db, "admin", phone);
		for (const args of [
			["admin", phone, old],
			["farmer", phone, current],
			["admin", "9000000078", current],
		])
			assert.throws(() => authorizeInvite(db, args[0], args[1], args[2], true));
		authorizeInvite(db, "admin", phone, current, true);
		assert.throws(() => authorizeInvite(db, "admin", phone, current, true));
		const expired = invite(db, "admin", phone);
		db.exec("UPDATE invites SET expires=0");
		assert.throws(() => authorizeInvite(db, "admin", phone, expired));
	} finally {
		db.close();
	}
});

import sharp from "sharp";
import { bank, documents, upload } from "./vault";

test("encrypted onboarding, safe image decoding, owner and finance boundaries", async () => {
	const { db, customer, admin, farmer, finance, delivery } = fixture();
	const previous = process.env.VAYAL_VAULT_KEY;
	process.env.VAYAL_VAULT_KEY = "ab".repeat(32);
	try {
		const details = {
			holder: "Test Farmer",
			account: "012345678901",
			ifsc: "TEST0123456",
		};
		const { id } = bank(db, farmer, details);
		assert.throws(() => documents(db, admin, id));
		assert.throws(() => documents(db, customer, id));
		assert.match(JSON.stringify(documents(db, finance, id)), /Test Farmer/);
		const raw = db.prepare("SELECT payload FROM vault").get()
			?.payload as Uint8Array;
		assert(!Buffer.from(raw).includes(details.account));
		await assert.rejects(
			upload(db, farmer, "farm", "", Buffer.from("not an image")),
		);
		const image = await sharp({
			create: { width: 10, height: 10, channels: 3, background: "green" },
		})
			.png()
			.toBuffer();
		const doc = await upload(db, farmer, "farm", "", image);
		assert.ok(documents(db, admin, doc.id));
		await assert.rejects(upload(db, delivery, "proof", "10", image));
		db.prepare("UPDATE vault SET payload=zeroblob(60) WHERE id=?").run(id);
		assert.throws(() => documents(db, farmer, id));
	} finally {
		db.close();
		if (previous) process.env.VAYAL_VAULT_KEY = previous;
		else delete process.env.VAYAL_VAULT_KEY;
	}
});
test("partial warehouse transfers preserve procurement, reconcile inventory and retain quarantine", () => {
	const { db, warehouse, admin, farmer } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,kg,price,owner) VALUES(1,'Beans',30,15,1); INSERT INTO stock(id,available,received,expires) VALUES(1,30,30,'2099-12-31')",
		);
		ops(db, admin, { action: "warehouse", name: "East" });
		ops(db, warehouse, {
			action: "inspect",
			batch: 1,
			quality: "Quarantined",
			weight: 30,
			grade: "A",
			reason: "Check",
		});
		const result = ops(db, warehouse, {
			action: "split",
			batch: 1,
			warehouse: 2,
			qty: 12,
		});
		assert.equal(
			result.inventory.reduce((s, x) => s + Number(x.available), 0),
			30,
		);
		assert.ok(result.reconciliation.every((x) => x.variance === 0));
		assert.equal(catalog(db, "2030-01-01").length, 0);
		assert.equal(ops(db, farmer).statements[0].value, 450);
		assert.throws(() =>
			ops(db, warehouse, { action: "split", batch: 1, warehouse: 2, qty: 19 }),
		);
	} finally {
		db.close();
	}
});

import { itinerary, savePolygon, validateLocation } from "./geo";

test("PostGIS validates boundaries and limits routes and return intake", async () => {
	const { db, customer, admin, warehouse } = fixture();
	try {
		db.exec("INSERT INTO areas(pin,enabled) VALUES('641001',1)");
		const area = {
			pin: "641001",
			ring: "[[76,10],[78,10],[78,12],[76,12],[76,10]]",
		};
		await assert.rejects(savePolygon(db, customer, area));
		await savePolygon(db, admin, area);
		const check = (location: string) =>
			validateLocation(db, { action: "order", pin: "641001", location });
		await check("77,11");
		await check("76,11");
		await assert.rejects(check("80,11"));
		await assert.rejects(check(""));
		assert.deepEqual(
			itinerary(
				["77,11", "80,11", "78,11"].map((location, oid) => ({
					location,
					oid,
					status: "Dispatched",
				})),
			).map((x) => x.order),
			[0, 2, 1],
		);
		db.exec(
			"INSERT INTO offers(id,crop,kg,price) VALUES(1,'Beans',2,10);INSERT INTO stock(id,available) VALUES(1,0);INSERT INTO orders(id,uid,status) VALUES(1,3,'Delivered');INSERT INTO lines(oid,batch,qty) VALUES(1,1,2);INSERT INTO cases(oid,kind) VALUES(1,'Return')",
		);
		const d = { action: "returnStock", caseId: 1, batch: 1, qty: 2 };
		assert.equal(ops(db, warehouse, d).inventory[0].quality, "Quarantined");
		assert.throws(() => ops(db, warehouse, d));
	} finally {
		db.close();
	}
});

import { report } from "./reports";

test("supplier controls, paging and audit access", () => {
	const { db, customer, admin, finance, warehouse } = fixture();
	try {
		ops(db, admin, { action: "supplier", name: "Test", contact: "Reference" });
		const d = {
			action: "supplierOrder",
			supplier: 1,
			product: "Cabbage",
			qty: 12,
			rate: 20,
		};
		for (let i = 0; i < 26; i++) ops(db, admin, d);
		assert.throws(() => report(db, customer, { report: "suppliers", page: 1 }));
		assert.throws(() => report(db, finance, { report: "audit", page: 1 }));
		assert.equal(
			report(db, admin, { report: "suppliers", page: 2 }).rows.length,
			1,
		);
		const decision = { action: "supplierDecision", id: 1, status: "Received" };
		assert.throws(() => ops(db, warehouse, decision));
		ops(db, admin, { ...decision, status: "Approved" });
		ops(db, warehouse, decision);
		assert.throws(() => ops(db, warehouse, decision));
		assert.equal(market(db, admin).incoming.length, 1);
	} finally {
		db.close();
	}
});

import { enforce, launch } from "./releases";

test("mandatory releases enforce server policy and count launches by platform", () => {
	const { db, admin } = fixture();
	try {
		ops(db, admin, {
			action: "release",
			platform: "shop",
			latest: "2.0.0",
			minimum: "1.5.0",
			notes: "Upgrade",
			enabled: "Yes",
			kind: "Optional",
			publish: "2022-01-01",
			build: 2,
		});
		assert.throws(() => enforce(db, "customer", "1.0.0"));
		assert.throws(() => enforce(db, "customer", ""));
		enforce(db, "customer", "1.6.0");
		enforce(db, "admin", "1.0.0");
		launch(db, "shop", "1.0.0");
		launch(db, "shop", "1.0.0");
		assert.equal(ops(db, admin).adoption[0].launches, 2);
	} finally {
		db.close();
	}
});

import { deliver, notifications } from "./notify";

test("external notification jobs respect consent, target isolation, backoff and deduplication", async () => {
	const { db, customer, admin } = fixture();
	try {
		notifications(db, customer, {
			action: "email",
			target: "person@example.invalid",
		});
		assert.throws(() =>
			notifications(db, customer, {
				action: "template",
				channel: "email",
				body: "Test",
			}),
		);
		assert.throws(() =>
			notifications(db, customer, {
				action: "push",
				target: {
					endpoint: "http://127.0.0.1",
					keys: { auth: "", p256dh: "" },
				},
			}),
		);
		const consent = (marketing: string) =>
			ops(db, customer, { action: "consent", marketing });
		const publish = (campaign: string) =>
			ops(db, admin, { action: "announcement", campaign, message: "Example" });
		consent("Yes");
		publish("sale");
		publish("sale");
		let n = 0;
		const send = async () => {
			if (!n++) throw Error("offline");
		};
		await deliver(db, send, 0);
		assert.equal(await deliver(db, send, 1), false);
		await deliver(db, send, 30001);
		publish("second");
		consent("No");
		await deliver(db, send, 40000);
		assert.equal(n, 2);
		assert.deepEqual(
			notifications(db, admin).logs.map((l) => l.status),
			["cancelled", "sent", "queued"],
		);
		assert.equal(notifications(db, customer).logs.length, 0);
	} finally {
		db.close();
	}
});

import { invoice } from "./invoices";

test("invoice snapshot is immutable, reconciles and denies unrelated users", () => {
	const { db, customer, finance, farmer } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,kg,price) VALUES(1,'Tomato',10,12);INSERT INTO stock(id,available) VALUES(1,7);INSERT INTO orders(id,uid,total,tax,discount,fee) VALUES(1,3,68,3,5,10);INSERT INTO lines(oid,batch,qty,rate,unit) VALUES(1,1,3,20,'kg');UPDATE orders SET status='Delivered';UPDATE offers SET crop='Other'",
		);
		assert.equal(invoice(db, customer, 1).items[0].item, "Tomato");
		assert.equal(invoice(db, finance, 1).variance, 0);
		assert.throws(() => invoice(db, farmer, 1));
		assert.throws(() => db.exec("DELETE FROM invoices"));
	} finally {
		db.close();
	}
});

import { backtest } from "./analytics";
import { help } from "./help";

test("forecast holdout and customer assistant scope", () => {
	const { db, customer, admin } = fixture();
	try {
		db.exec(
			"INSERT INTO offers(id,crop,kg,price) VALUES(1,'Beans',10,2);INSERT INTO stock(id,available) VALUES(1,4)",
		);
		for (let i = 0; i < 12; i++) {
			db.prepare(
				"INSERT INTO orders(id,uid,status,created) VALUES(?,3,'Delivered',datetime('now',?))",
			).run(i + 1, `-${7 * i + 2} days`);
			db.prepare("INSERT INTO lines(oid,batch,qty,rate) VALUES(?,1,5,20)").run(
				i + 1,
			);
		}
		const result = backtest(db)[0];
		assert.ok("holdoutError" in result);
		assert.equal(result.holdoutError, 0);
		assert.equal(result.next, 5);
		db.exec("INSERT INTO orders(id,uid,status) VALUES(20,1,'Packed')");
		assert.match(
			help(db, customer, { question: "track order 20", ta: false }).answer,
			/No matching/,
		);
		assert.match(
			help(db, customer, { question: "track order 1", ta: false }).answer,
			/Delivered/,
		);
		assert.throws(() =>
			help(db, admin, { question: "track order", ta: false }),
		);
	} finally {
		db.close();
	}
});
