import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from "@nestjs/common";
import { z } from "zod";
export const shopSchema = `
CREATE TABLE catalogue(id INTEGER PRIMARY KEY REFERENCES stock(id),category TEXT,description TEXT,unit TEXT,photo TEXT,origin TEXT,discount INTEGER,tax INTEGER,seasonal INTEGER);
CREATE TABLE profiles(uid INTEGER PRIMARY KEY REFERENCES users(id),name TEXT);
CREATE TABLE addresses(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users(id),address TEXT,pin TEXT,UNIQUE(uid,address,pin));
CREATE TABLE saved(uid INTEGER REFERENCES users(id),batch INTEGER REFERENCES stock(id),PRIMARY KEY(uid,batch));
CREATE TABLE tickets(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users(id),message TEXT,reply TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
ALTER TABLE areas ADD COLUMN fee INTEGER DEFAULT 0;
ALTER TABLE areas ADD COLUMN slot TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN slot TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN fee INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN tax INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN discount INTEGER DEFAULT 0;
ALTER TABLE lines ADD COLUMN unit TEXT DEFAULT 'kg';`;
const id = z.number().int().positive();
const pin = z.string().regex(/^[1-9]\d{5}$/);
const address = z.string().trim().min(8).max(250);
const text = z.string().trim().min(1).max(500);
export const basket = {
	location: z.string().max(64).default(""),
	coupon: z.string().trim().toUpperCase().max(24).default(""),
	pin,
	slot: z.string().max(100).default(""),
	items: z
		.array(z.object({ id, qty: id.max(500) }))
		.min(1)
		.max(50),
};
export const purchase = z.object({
	action: z.literal("order"),
	address,
	ref: z.uuid(),
	...basket,
	expected: z.number().int().nonnegative().optional(),
});
export const customerActions = [
	z.object({
		action: z.literal("cart"),
		items: z.array(z.object({ id, qty: id.max(500) })).max(50),
	}),
	z.object({
		action: z.literal("allocation"),
		rule: z.enum(["FEFO", "FIFO", "Manual"]),
	}),
	z.object({
		action: z.literal("coupon"),
		code: z
			.string()
			.trim()
			.toUpperCase()
			.regex(/^[A-Z0-9_-]{2,24}$/),
		percent: id.max(100),
		expires: z.iso.date(),
		enabled: z.enum(["Yes", "No"]),
	}),
	z.object({ action: z.literal("profile"), name: text.max(80) }),
	z.object({ action: z.literal("address"), address, pin }),
	z.object({ action: z.literal("forget"), id }),
	z.object({ action: z.literal("save"), id }),
	z.object({ action: z.literal("ticket"), message: text }),
	z.object({ action: z.literal("reply"), id, message: text }),
	z.object({
		action: z.literal("zone"),
		pin,
		fee: z.number().int().min(0).max(10000),
		slot: z.string().trim().max(100),
	}),
	z.object({
		action: z.literal("product"),
		id,
		category: text.max(60),
		unit: text.max(16),
		description: text,
		photo: z
			.string()
			.regex(/^\/products\/[\w-]+\.(jpg|png|webp)$/)
			.or(z.literal("")),
		origin: z.string().max(80),
		discount: z.number().int().min(0).max(100),
		tax: z.number().int().min(0).max(100),
		seasonal: z.boolean(),
	}),
] as const;
type Cmd = z.infer<(typeof customerActions)[number]>;
export function edit(db: DatabaseSync, uid: number, admin: boolean, d: Cmd) {
	if (
		admin !==
		["allocation", "coupon", "reply", "zone", "product"].includes(d.action)
	)
		throw new ForbiddenException();
	switch (d.action) {
		case "cart":
			db.prepare("DELETE FROM carts WHERE uid=?").run(uid);
			for (const item of d.items) {
				if (
					!db
						.prepare(
							"INSERT OR IGNORE INTO carts SELECT ?,id,? FROM stock WHERE id=? AND available>=?",
						)
						.run(uid, item.qty, item.id, item.qty).changes
				)
					throw new ConflictException();
			}
			break;
		case "profile":
			db.prepare("INSERT OR REPLACE INTO profiles VALUES(?,?)").run(
				uid,
				d.name,
			);
			break;
		case "address":
			db.prepare(
				"INSERT OR IGNORE INTO addresses(uid,address,pin) VALUES(?,?,?)",
			).run(uid, d.address, d.pin);
			break;
		case "forget":
			db.prepare("DELETE FROM addresses WHERE id=? AND uid=?").run(d.id, uid);
			break;
		case "save":
			if (
				!db.prepare("DELETE FROM saved WHERE uid=? AND batch=?").run(uid, d.id)
					.changes
			)
				db.prepare("INSERT INTO saved SELECT ?,id FROM stock WHERE id=?").run(
					uid,
					d.id,
				);
			break;
		case "ticket":
			if (
				db.prepare("SELECT enabled FROM flags WHERE name='tickets'").get()
					?.enabled === 0
			)
				throw new ForbiddenException();
			db.prepare("INSERT INTO tickets(uid,message) VALUES(?,?)").run(
				uid,
				d.message,
			);
			break;
		case "allocation":
			db.prepare("UPDATE settings SET allocation=?").run(d.rule);
			break;
		case "coupon":
			db.prepare("INSERT OR REPLACE INTO coupons VALUES(?,?,?,?)").run(
				d.code,
				d.percent,
				d.expires,
				Number(d.enabled === "Yes"),
			);
			break;
		case "reply":
			db.prepare("UPDATE tickets SET reply=? WHERE id=?").run(d.message, d.id);
			break;
		case "zone":
			if (
				!db
					.prepare("UPDATE areas SET fee=?,slot=? WHERE pin=?")
					.run(d.fee, d.slot, d.pin).changes
			)
				throw new ConflictException();
			break;
		case "product":
			if (!db.prepare("SELECT 1 FROM stock WHERE id=?").get(d.id))
				throw new BadRequestException();
			db.prepare(
				"INSERT OR REPLACE INTO catalogue VALUES(?,?,?,?,?,?,?,?,?)",
			).run(
				d.id,
				d.category,
				d.description,
				d.unit,
				d.photo,
				d.origin,
				d.discount,
				d.tax,
				Number(d.seasonal),
			);
	}
}
export function quote(
	db: DatabaseSync,
	d: z.infer<typeof purchase> | z.infer<typeof preview>,
	today: string,
) {
	const area = db
		.prepare("SELECT fee,slot FROM areas WHERE enabled=1 AND pin=?")
		.get(d.pin);
	if (
		!area ||
		db.prepare("SELECT paused FROM settings").get()?.paused ||
		((d.slot || String(area.slot).length) &&
			!String(area.slot).split("|").includes(d.slot)) ||
		new Set(d.items.map((x) => x.id)).size !== d.items.length
	)
		throw new ConflictException();
	const promo = d.coupon
		? db
				.prepare(
					"SELECT percent FROM coupons WHERE code=? AND expires>=? AND enabled=1",
				)
				.get(d.coupon, today)
		: { percent: 0 };
	if (!promo) throw new ConflictException();
	let subtotal = 0,
		discount = 0,
		tax = 0;
	const lines = d.items.map((item) => {
		const row = db
			.prepare(
				"SELECT rate,discount,tax,unit FROM sale_lots WHERE id=? AND available>=? AND expires>=?",
			)
			.get(item.id, item.qty, today);
		if (!row) throw new ConflictException();
		const rule = db
			.prepare("SELECT allocation FROM settings")
			.get()?.allocation;
		if (rule !== "Manual") {
			const before = db
				.prepare(
					"SELECT a.id,a.available FROM sale_lots a JOIN sale_lots b ON a.crop=b.crop AND a.unit=b.unit AND a.rate=b.rate AND a.grade IS b.grade AND a.origin IS b.origin AND a.discount=b.discount AND a.tax=b.tax WHERE b.id=? AND a.expires>=? AND CASE WHEN ?='FEFO' THEN (a.expires,a.id)<(b.expires,b.id) ELSE a.id<b.id END",
				)
				.all(item.id, today, rule ?? "FEFO");
			if (
				before.some(
					(a) => !d.items.some((x) => x.id === a.id && x.qty === a.available),
				)
			)
				throw new ConflictException();
		}
		const gross = Number(row.rate) * item.qty,
			off = Math.floor(
				(gross * Math.max(Number(row.discount), Number(promo.percent)) + 50) /
					100,
			);
		subtotal += gross;
		discount += off;
		tax += Math.floor(((gross - off) * Number(row.tax) + 50) / 100);
		return {
			...item,
			discount: Math.max(Number(row.discount), Number(promo.percent)),
			tax: Number(row.tax),
			rate: Number(row.rate),
			unit: String(row.unit),
		};
	});
	const fee = Number(area.fee);
	return {
		subtotal,
		discount,
		tax,
		fee,
		total: subtotal - discount + tax + fee,
		lines,
	};
}
export const preview = z.object({ action: z.literal("quote"), ...basket });
export function catalog(db: DatabaseSync, today: string, admin = false) {
	return db
		.prepare(
			`SELECT stock.*,crop,coalesce(category,'Fresh produce') category,description,coalesce(unit,measure) unit,photo,origin,coalesce(discount,0) discount,coalesce(tax,0) tax,seasonal,(SELECT sum(qty) FROM lines JOIN orders ON orders.id=oid WHERE batch=stock.id AND orders.status='Delivered') sold FROM stock JOIN offers USING(id) LEFT JOIN catalogue USING(id) WHERE ? OR (quality='Passed' AND available>0 AND expires>=?) ORDER BY sold DESC,expires`,
		)
		.all(Number(admin), today);
}
