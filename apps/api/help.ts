import type { DatabaseSync } from "node:sqlite";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { session } from "./accounts";
export function help(db: DatabaseSync, cookie: string, input: unknown) {
	const user = session(db, cookie);
	if (user.role !== "customer") throw new ForbiddenException();
	const parsed = z
		.object({ question: z.string().trim().min(1).max(300), ta: z.boolean() })
		.safeParse(input);
	if (!parsed.success) throw new BadRequestException();
	const { question, ta } = parsed.data;
	const pin = question.match(/\b[1-9]\d{5}\b/)?.[0];
	if (pin) {
		const area = db
			.prepare("SELECT slot,fee FROM areas WHERE enabled=1 AND pin=?")
			.get(pin);
		return area
			? {
					answer: `${ta ? "அஞ்சல் பகுதி செயல்படுகிறது. இறுதி முகவரியைச் சரிபார்க்கவும்." : "PIN enabled. Final coverage is checked at checkout."} ₹${area.fee} · ${area.slot}`,
				}
			: { answer: ta ? "இங்கு விநியோகம் இல்லை." : "This PIN is not enabled." };
	}
	if (/cancel|ரத்து/i.test(question))
		return {
			answer: ta
				? "பெறப்பட்ட நிலையில் மட்டும் ரத்து செய்யலாம்."
				: "Use Cancel order while your order is Received. After acceptance open a support request.",
		};
	if (/return|damage|திருப்ப/i.test(question))
		return {
			answer: ta
				? "பணியிடத்தில் ஆர்டர் எண்ணுடன் புகார் அளிக்கவும்."
				: "Open an order case under Workspace. Choose Return and enter the order number and reason.",
		};
	if (/order|track|where|ஆர்டர்|நிலை/i.test(question)) {
		const id = question.match(/\d+/)?.[0];
		const row = db
			.prepare(
				"SELECT id,status FROM orders WHERE uid=? AND (? IS NULL OR id=?) ORDER BY id DESC LIMIT 1",
			)
			.get(user.id, id ?? null, id ?? null);
		return {
			answer: row
				? `#${row.id} · ${row.status}`
				: ta
					? "ஆர்டர் இல்லை"
					: "No matching order on this account.",
		};
	}
	return {
		answer: ta
			? "உதவி கோரிக்கையைச் சமர்ப்பிக்கவும்."
			: "I can check a PIN, order status, cancellation or returns. For anything else use Contact support below.",
	};
}
