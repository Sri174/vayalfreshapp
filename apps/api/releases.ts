import type { DatabaseSync } from "node:sqlite";
import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
export const platform = z.enum(["shop", "farmer", "staff", "admin"]);
export const version = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
export const release = z.object({
	action: z.literal("release"),
	platform,
	latest: version,
	minimum: version,
	build: z.number().int().positive(),
	notes: z.string().trim().min(1).max(500),
	kind: z.enum(["Optional", "Recommended", "Mandatory", "Maintenance"]),
	publish: z.iso.date(),
	enabled: z.enum(["Yes", "No"]),
});
export function compare(a: string, b: string) {
	const parts = b.split(".").map(Number);
	return (
		a
			.split(".")
			.map((v, i) => Number(v) - parts[i])
			.find((n) => n !== 0) ?? 0
	);
}
export function checkRelease(db: DatabaseSync, app: string, current: string) {
	if (!platform.safeParse(app).success || !version.safeParse(current).success)
		throw new BadRequestException();
	const row = db
		.prepare(
			"SELECT * FROM releases WHERE platform=? AND enabled AND publish<=date('now','+330 minutes') ORDER BY build DESC LIMIT 1",
		)
		.get(app);
	if (!row) return { kind: "Current" };
	if (row.kind === "Maintenance") return row;
	if (compare(current, String(row.minimum)) < 0)
		return { ...row, kind: "Mandatory" };
	return compare(current, String(row.latest)) < 0 ? row : { kind: "Current" };
}

import { HttpException } from "@nestjs/common";
export function enforce(db: DatabaseSync, role: string, build: string) {
	const app = ["admin", "superadmin"].includes(role)
		? "admin"
		: role === "farmer"
			? "farmer"
			: role === "customer"
				? "shop"
				: "staff";
	const current = version.safeParse(build).success ? build : "0.0.0";
	const update = checkRelease(db, app, current);
	if (update.kind === "Mandatory" || update.kind === "Maintenance")
		throw new HttpException(
			"Web release unavailable",
			update.kind === "Mandatory" ? 426 : 503,
		);
}
export function launch(db: DatabaseSync, app: string, v: string) {
	const data = checkRelease(db, app, v);
	db.prepare(
		"INSERT INTO adoption VALUES(?,?,date('now'),1) ON CONFLICT(platform,version,day) DO UPDATE SET launches=launches+1",
	).run(app, v);
	return data;
}
