import type { DatabaseSync } from "node:sqlite";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
} from "@nestjs/common";
import { Pool } from "pg";
import { z } from "zod";
import { session } from "./accounts";
import { atomic } from "./database";
import { can } from "./identity";

const point = z.tuple([
	z.number().min(-180).max(180),
	z.number().min(-90).max(90),
]);
let local: Promise<PGlite> | undefined;
let remote: Pool | undefined;
export async function checkPolygon(ring: unknown, coords?: unknown) {
	const polygon = z.array(point).min(4).max(500).safeParse(ring);
	if (
		!polygon.success ||
		JSON.stringify(polygon.data[0]) !== JSON.stringify(polygon.data.at(-1))
	)
		throw new BadRequestException();
	const p = point.safeParse(coords ?? polygon.data[0]);
	if (!p.success) throw new BadRequestException();
	const args = [
		JSON.stringify({ type: "Polygon", coordinates: [polygon.data] }),
		...p.data,
	];
	const sql =
		"WITH shape AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1::text),4326) g) SELECT ST_IsValid(g) AND ST_Area(g)>0 AND ST_Covers(g,ST_SetSRID(ST_MakePoint($2::float8,$3::float8),4326)) ok FROM shape";
	if (process.env.POSTGIS_URL) {
		remote ??= new Pool({
			connectionString: process.env.POSTGIS_URL,
			max: 4,
			connectionTimeoutMillis: 4000,
		});
		return Boolean((await remote.query(sql, args)).rows[0]?.ok);
	}
	local ??= (async () => {
		const pg = new PGlite({ extensions: { postgis } });
		await pg.exec("CREATE EXTENSION postgis");
		return pg;
	})();
	return (await (await local).query<{ ok: boolean }>(sql, args)).rows[0].ok;
}
export async function savePolygon(
	db: DatabaseSync,
	cookie: string,
	body: unknown,
) {
	const u = session(db, cookie);
	if (!can(u.role, "coverage")) throw new ForbiddenException();
	const parsed = z
		.object({
			pin: z.string().regex(/^[1-9]\d{5}$/),
			ring: z.string().max(20000),
		})
		.safeParse(body);
	if (!parsed.success) throw new BadRequestException();
	const d = parsed.data;
	if (d.ring) {
		let ring: unknown;
		try {
			ring = JSON.parse(d.ring);
		} catch {
			throw new BadRequestException();
		}
		if (!(await checkPolygon(ring))) throw new BadRequestException();
	}
	session(db, cookie);
	atomic(db, () => {
		if (
			!db.prepare("UPDATE areas SET polygon=? WHERE pin=?").run(d.ring, d.pin)
				.changes
		)
			throw new ConflictException();
		db.prepare("INSERT INTO history(actor,action,details) VALUES(?,?,?)").run(
			u.id,
			"polygon",
			JSON.stringify(d),
		);
	});
	return { ok: true };
}
export async function validateLocation(db: DatabaseSync, body: unknown) {
	const result = z
		.object({
			action: z.enum(["quote", "order"]),
			pin: z.string(),
			location: z.string().optional(),
		})
		.safeParse(body);
	if (!result.success) return;
	const { pin, location } = result.data;
	const ring = db
		.prepare("SELECT polygon FROM areas WHERE pin=?")
		.get(pin)?.polygon;
	if (!ring) return;
	if (
		!location ||
		!/^[-\d.]+,\s*[-\d.]+$/.test(location) ||
		!(await checkPolygon(
			JSON.parse(String(ring)),
			location.split(",").map(Number),
		))
	)
		throw new ConflictException();
	if (
		db.prepare("SELECT polygon FROM areas WHERE pin=?").get(pin)?.polygon !==
		ring
	)
		throw new ConflictException();
}
export function itinerary(rows: Record<string, unknown>[]) {
	const left = rows.filter((x) => x.status === "Dispatched" && x.location);
	const output = [];
	let from = [0, 0];
	while (left.length) {
		const distance = (s: unknown) =>
			String(s)
				.split(",")
				.reduce((n, x, i) => n + (Number(x) - from[i]) ** 2, 0);
		if (output.length)
			left.sort((a, b) => distance(a.location) - distance(b.location));
		const row = left.shift();
		if (!row) break;
		from = String(row.location).split(",").map(Number);
		output.push({
			stop: output.length + 1,
			order: row.oid,
			location: row.location,
		});
	}
	return output;
}
