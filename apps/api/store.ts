import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
import { open } from "./database";
export class Store {
	db = open();
	onModuleDestroy() {
		this.db.close();
	}
	role(auth: string) {
		const role = session(this.db, auth).role;
		return role === "superadmin" ? "ADMIN" : role.toUpperCase();
	}
	list(auth: string) {
		const admin = this.role(auth) === "ADMIN";
		return {
			offers: !admin
				? this.db
						.prepare("SELECT * FROM offers WHERE owner=? ORDER BY id DESC")
						.all(session(this.db, auth).id)
				: this.db.prepare("SELECT * FROM offers ORDER BY id DESC").all(),
			areas: admin
				? this.db.prepare("SELECT * FROM areas ORDER BY pin").all()
				: [],
		};
	}
	update(auth: string, body: unknown) {
		const role = this.role(auth);
		const parsed = z
			.discriminatedUnion("action", [
				z.object({
					action: z.literal("offer"),
					crop: z.string().trim().min(1).max(64),
					measure: z.string().trim().min(1).max(16).default("kg"),
					kg: z.number().int().positive().max(100000),
					price: z.number().int().positive().max(100000),
				}),
				z.object({
					action: z.literal("review"),
					id: z.number().int().positive(),
					status: z.enum(["Approved", "Declined"]),
				}),
				z.object({
					action: z.literal("area"),
					pin: z.string().regex(/^[1-9]\d{5}$/),
					enabled: z.boolean(),
				}),
			])
			.safeParse(body);
		if (!parsed.success) throw new BadRequestException();
		const d = parsed.data;
		if (d.action === "offer") {
			if (role !== "FARMER") throw new ForbiddenException();
			this.db
				.prepare(
					"INSERT INTO offers(crop,kg,price,owner,measure) VALUES(?,?,?,?,?)",
				)
				.run(d.crop, d.kg, d.price, session(this.db, auth).id, d.measure);
		} else {
			if (role !== "ADMIN") throw new ForbiddenException();
			if (d.action === "area")
				this.db
					.prepare(
						"INSERT INTO areas(pin,enabled) VALUES(?,?) ON CONFLICT(pin) DO UPDATE SET enabled=excluded.enabled",
					)
					.run(d.pin, Number(d.enabled));
			else if (
				!this.db
					.prepare(
						"UPDATE offers SET status=? WHERE id=? AND status='Pending' AND id NOT IN (SELECT offer FROM purchases)",
					)
					.run(d.status, d.id).changes
			)
				throw new BadRequestException();
		}
		return this.list(auth);
	}
}
