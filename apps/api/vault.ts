import {
	createCipheriv,
	createDecipheriv,
	randomBytes,
	randomUUID,
} from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
	BadRequestException,
	ForbiddenException,
	ServiceUnavailableException,
} from "@nestjs/common";
import sharp from "sharp";
import { z } from "zod";
import { session } from "./accounts";
import { atomic } from "./database";
import { can } from "./identity";

function key() {
	const hex = process.env.VAYAL_VAULT_KEY || "";
	if (!/^[a-fA-F0-9]{64}$/.test(hex)) throw new ServiceUnavailableException();
	return Buffer.from(hex, "hex");
}
function audit(db: DatabaseSync, actor: number, id: string, action: string) {
	db.prepare("INSERT INTO history(actor,action,details) VALUES(?,?,?)").run(
		actor,
		action,
		JSON.stringify({ id }),
	);
}
function write(
	db: DatabaseSync,
	owner: number,
	kind: string,
	oid: number | null,
	buf: Buffer,
) {
	const id = randomUUID(),
		iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key(), iv);
	cipher.setAAD(Buffer.from(JSON.stringify([id, owner, kind, oid])));
	const payload = Buffer.concat([
		iv,
		cipher.update(buf),
		cipher.final(),
		cipher.getAuthTag(),
	]);
	return atomic(db, () => {
		if (kind === "bank")
			db.prepare("DELETE FROM vault WHERE owner=? AND kind='bank'").run(owner);
		db.prepare(
			"INSERT INTO vault(id,owner,kind,oid,payload) VALUES(?,?,?,?,?)",
		).run(id, owner, kind, oid, payload);
		audit(db, owner, id, `upload-${kind}`);
		return { id };
	});
}
export function bank(db: DatabaseSync, cookie: string, data: unknown) {
	const u = session(db, cookie);
	if (u.role !== "farmer") throw new ForbiddenException();
	const d = z
		.object({
			holder: z.string().trim().min(2).max(100),
			ifsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/),
			account: z.string().regex(/^\d{6,20}$/),
		})
		.safeParse(data);
	if (!d.success) throw new BadRequestException();
	return write(db, u.id, "bank", null, Buffer.from(JSON.stringify(d.data)));
}
export async function upload(
	db: DatabaseSync,
	cookie: string,
	kind: string,
	order: string,
	bytes: Buffer,
) {
	const u = session(db, cookie);
	const oid = kind === "proof" ? Number(order) : null;
	if (
		!(kind === "farm" && u.role === "farmer") &&
		!(
			kind === "proof" &&
			u.role === "delivery" &&
			Number.isSafeInteger(oid) &&
			db
				.prepare("SELECT 1 FROM assignments WHERE uid=? AND oid=?")
				.get(u.id, oid)
		)
	)
		throw new ForbiddenException();
	let safe: Buffer;
	try {
		const image = sharp(bytes, {
			limitInputPixels: 16000000,
			failOn: "warning",
		});
		const meta = await image.metadata();
		if (
			!["jpeg", "png", "webp"].includes(meta.format) ||
			Number(meta.pages) > 1
		)
			throw Error();
		safe = await image
			.rotate()
			.resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
			.jpeg({ quality: 88 })
			.toBuffer();
	} catch {
		throw new BadRequestException();
	}
	if (session(db, cookie).id !== u.id) throw new ForbiddenException();
	return write(db, u.id, kind, oid, safe);
}
export function documents(db: DatabaseSync, cookie: string, id?: string) {
	const u = session(db, cookie);
	const params = [
		u.id,
		Number(can(u.role, "procure")),
		Number(can(u.role, "coverage")),
		Number(u.role === "finance" || u.role === "superadmin"),
	];
	const access =
		"(owner=? OR (kind='farm' AND ?) OR (kind='proof' AND ?) OR (kind='bank' AND ?))";
	if (!id)
		return db
			.prepare(
				"SELECT id,owner,kind,oid,created FROM vault WHERE " +
					access +
					" ORDER BY created DESC",
			)
			.all(...params);
	const row = db
		.prepare(`SELECT * FROM vault WHERE id=? AND ${access}`)
		.get(id, ...params);
	if (!row) throw new ForbiddenException();
	const payload = Buffer.from(row.payload as Uint8Array);
	const cipher = createDecipheriv(
		"aes-256-gcm",
		key(),
		payload.subarray(0, 12),
	);
	cipher.setAAD(
		Buffer.from(JSON.stringify([id, row.owner, row.kind, row.oid])),
	);
	cipher.setAuthTag(payload.subarray(-16));
	const data = Buffer.concat([
		cipher.update(payload.subarray(12, -16)),
		cipher.final(),
	]);
	audit(db, u.id, id, "document-read");
	return {
		kind: row.kind,
		content: row.kind === "bank" ? data.toString() : data.toString("base64"),
	};
}
