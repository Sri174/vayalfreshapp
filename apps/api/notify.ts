import type { DatabaseSync } from "node:sqlite";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import mail from "nodemailer";
import push from "web-push";
import { z } from "zod";
import { session } from "./accounts";
import { atomic, open } from "./database";
import { can } from "./identity";

const endpoint = z.url().refine((raw) => {
	const url = new URL(raw);
	return (
		url.protocol === "https:" &&
		!url.port &&
		!url.username &&
		!url.password &&
		[
			"fcm.googleapis.com",
			"updates.push.services.mozilla.com",
			"web.push.apple.com",
		].includes(url.hostname)
	);
});
const subscription = z.object({
	endpoint,
	keys: z.object({ p256dh: z.string().max(160), auth: z.string().max(100) }),
});
const channel = z.enum(["email", "push"]);
const command = z.discriminatedUnion("action", [
	z.object({ action: z.literal("email"), target: z.email().max(254) }),
	z.object({ action: z.literal("push"), target: subscription }),
	z.object({ action: z.literal("remove"), channel }),
	z.object({
		action: z.literal("template"),
		channel,
		body: z.string().trim().min(1).max(250),
	}),
]);
export function notifications(
	db: DatabaseSync,
	cookie: string,
	data?: unknown,
) {
	const u = session(db, cookie);
	const admin = can(u.role, "admin");
	if (data !== undefined) {
		const result = command.safeParse(data);
		if (!result.success) throw new BadRequestException();
		const d = result.data;
		atomic(db, () => {
			if (d.action === "template") {
				if (!admin) throw new ForbiddenException();
				db.prepare("UPDATE templates SET body=? WHERE channel=?").run(
					d.body,
					d.channel,
				);
			} else {
				const ch = d.action === "remove" ? d.channel : d.action;
				db.prepare(
					"UPDATE outbox SET state='cancelled' WHERE state IN ('queued','sending') AND channel=? AND mid IN(SELECT id FROM inbox WHERE uid=?)",
				).run(ch, u.id);
				db.prepare("DELETE FROM contacts WHERE uid=? AND channel=?").run(
					u.id,
					ch,
				);
				if (d.action !== "remove")
					db.prepare("INSERT INTO contacts VALUES(?,?,?)").run(
						u.id,
						ch,
						JSON.stringify(d.target),
					);
			}
			db.prepare("INSERT INTO history(actor,action,details) VALUES(?,?,?)").run(
				u.id,
				"notification",
				d.action,
			);
		});
	}
	return {
		key: process.env.VAPID_PUBLIC_KEY || "",
		channels: db
			.prepare("SELECT channel FROM contacts WHERE uid=?")
			.all(u.id)
			.map((x) => x.channel),
		templates: admin ? db.prepare("SELECT * FROM templates").all() : [],
		logs: admin
			? db.prepare("SELECT * FROM deliveries ORDER BY id DESC LIMIT 50").all()
			: [],
	};
}
type Job = {
	id: number;
	channel: string;
	attempts: number;
	target: string;
	body: string;
	active: number;
	reference: string;
	marketing: number;
};
async function transmit(job: Job) {
	if (
		process.env.VAYAL_TEST_OTP ||
		process.env.VAYAL_DB?.includes("vayal-local") ||
		process.env.VAYAL_SEND !== "enabled"
	)
		throw Error("Delivery disabled");
	if (job.channel === "email") {
		const url = new URL(process.env.SMTP_URL || "about:blank");
		if (url.protocol !== "smtps:") throw Error();
		const transport = mail.createTransport(url.toString());
		try {
			await transport.sendMail({
				from: z.email().parse(process.env.SMTP_FROM),
				to: z.email().parse(JSON.parse(job.target)),
				subject: "Vayal Fresh",
				text: job.body,
				disableFileAccess: true,
				disableUrlAccess: true,
			});
		} finally {
			transport.close();
		}
	} else {
		const options = z
			.object({
				subject: z.string().startsWith("mailto:"),
				publicKey: z.string().min(1),
				privateKey: z.string().min(1),
			})
			.parse({
				subject: process.env.VAPID_SUBJECT,
				publicKey: process.env.VAPID_PUBLIC_KEY,
				privateKey: process.env.VAPID_PRIVATE_KEY,
			});
		await push.sendNotification(
			subscription.parse(JSON.parse(job.target)),
			job.body,
			{ vapidDetails: options, timeout: 12000 },
		);
	}
}
export async function deliver(
	db: DatabaseSync,
	send = transmit,
	now = Date.now(),
) {
	const job = atomic(db, () => {
		const j = db
			.prepare(
				`SELECT o.id,o.channel,o.attempts,c.target,t.body,u.active,i.reference,p.marketing FROM outbox o JOIN inbox i ON i.id=o.mid JOIN users u ON u.id=i.uid LEFT JOIN contacts c ON c.uid=i.uid AND c.channel=o.channel JOIN templates t ON t.channel=o.channel LEFT JOIN preferences p ON p.uid=i.uid WHERE o.state IN ('queued','sending') AND o.due<=? ORDER BY o.id LIMIT 1`,
			)
			.get(now) as Job | undefined;
		if (j)
			db.prepare(
				"UPDATE outbox SET state='sending',due=?,attempts=attempts+1 WHERE id=?",
			).run(now + 600000, j.id);
		return j;
	});
	if (!job) return false;
	let status = "sent";
	if (
		!job.active ||
		!job.target ||
		(job.reference?.startsWith("campaign-") && !job.marketing)
	)
		status = "cancelled";
	else
		try {
			await send(job);
		} catch {
			status = job.attempts >= 4 ? "failed" : "queued";
		}
	atomic(db, () => {
		db.prepare(
			"UPDATE outbox SET state=?,due=? WHERE id=? AND state='sending'",
		).run(status, now + 30000 * 2 ** job.attempts, job.id);
		db.prepare("INSERT INTO deliveries(job,status) VALUES(?,?)").run(
			job.id,
			status,
		);
	});
	return true;
}
if (require.main === module) {
	if (
		!process.env.VAYAL_DB ||
		process.env.VAYAL_SEND !== "enabled" ||
		process.env.VAYAL_DB.includes("vayal-local")
	)
		throw Error("Select a non-local database and enable delivery explicitly");
	const db = open();
	async function poll() {
		try {
			while (await deliver(db)) {}
		} finally {
			setTimeout(poll, 5000);
		}
	}
	void poll();
}
