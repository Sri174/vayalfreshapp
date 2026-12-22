"use client";
import Link from "next/link";
import { useState } from "react";
import { Access, account, Security } from "./access";
import { apiFetch } from "./client";
import { useLocale } from "./locale";
import Market from "./market";
import Ops from "./ops";

type Data = {
	offers: {
		id: number;
		crop: string;
		measure: string;
		kg: number;
		price: number;
		status: string;
	}[];
	areas: { pin: string; enabled: number }[];
};
export default function Portal({ admin }: { admin: boolean }) {
	const { t } = useLocale();
	const [data, set] = useState<Data>();

	const [msg, say] = useState("");
	const [busy, wait] = useState(false);
	async function send(body?: object) {
		wait(true);
		try {
			const r = await apiFetch(`/portal/${admin ? "admin" : "farmer"}`, {
				method: body ? "POST" : "GET",
				headers: {
					"Content-Type": "application/json",
					"x-vayal": "1",
				},
				body: JSON.stringify(body),
			});
			if (!r.ok) {
				say(
					r.status === 403
						? t("Sign in again to continue.")
						: t("Request failed. Check the details and refresh."),
				);
				return;
			}
			set(await r.json());
			say(body ? t("Saved.") : "");
		} catch {
			say(t("Cannot reach the API."));
		} finally {
			wait(false);
		}
	}
	return (
		<section className="desk">
			<Link href="/">{t("← Vayal Fresh")}</Link>
			<h1>
				{admin ? t("Admin") : t("Farmer")} {t("portal")}
			</h1>
			<p role="status">{msg}</p>
			{!data ? (
				<Access kind={admin ? "admin" : "farmer"} done={() => send()} />
			) : (
				<>
					<button type="button" disabled={busy} onClick={() => send()}>
						{" "}
						{t("Refresh")}{" "}
					</button>{" "}
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							set(undefined);
							void account({ action: "logout" });
							say("");
						}}
					>
						{" "}
						{t("Sign out")}{" "}
					</button>
					<Security />
					<Ops
						rights={
							admin
								? ["admin", "procure", "intake", "dispatch", "report"]
								: ["offer"]
						}
					/>
					{admin && <Market admin />}
					<h2>{admin ? t("Delivery areas") : t("Offer your harvest")}</h2>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							const f = new FormData(e.currentTarget);
							send(
								admin
									? { action: "area", pin: f.get("pin"), enabled: true }
									: {
											action: "offer",
											crop: f.get("crop"),
											measure: f.get("measure"),
											kg: Number(f.get("kg")),
											price: Number(f.get("price")),
										},
							);
						}}
					>
						{admin ? (
							<input
								name="pin"
								required
								pattern="[1-9][0-9]{5}"
								placeholder={t("PIN code")}
								aria-label={t("PIN code")}
							/>
						) : (
							<>
								<input
									name="crop"
									required
									maxLength={64}
									placeholder={t("Crop")}
									aria-label={t("Crop")}
								/>
								<input
									name="measure"
									aria-label={t("Unit of measure")}
									defaultValue="kg"
									required
									maxLength={16}
								/>
								<input
									name="kg"
									required
									min="1"
									max="100000"
									type="number"
									placeholder={t("Quantity")}
									aria-label={t("Quantity")}
								/>
								<input
									name="price"
									required
									min="1"
									max="100000"
									type="number"
									placeholder={t("₹ per unit")}
									aria-label={t("Rupees per unit")}
								/>
							</>
						)}
						<button type="submit" disabled={busy}>
							{admin ? t("Enable delivery") : t("Submit offer")}
						</button>
					</form>
					{data.areas.map((a) => (
						<article key={a.pin}>
							{a.pin} · {a.enabled ? t("Active") : t("Paused")}{" "}
							<button
								type="button"
								disabled={busy}
								onClick={() =>
									send({ action: "area", pin: a.pin, enabled: !a.enabled })
								}
							>
								{a.enabled ? t("Pause") : t("Enable")}
							</button>
						</article>
					))}
					<h2>{t("Harvest offers")}</h2>
					{!data.offers.length && <p>{t("No offers yet.")}</p>}
					{data.offers.map((o) => (
						<article key={o.id}>
							<b>{o.crop}</b> · {o.kg} {o.measure} · ₹{o.price}/{o.measure} ·{" "}
							{o.status}{" "}
							{admin &&
								o.status === "Pending" &&
								["Approved", "Declined"].map((status) => (
									<button
										key={status}
										type="button"
										disabled={busy}
										onClick={() => send({ action: "review", id: o.id, status })}
									>
										{status === "Approved" ? t("Approve") : t("Decline")}
									</button>
								))}
						</article>
					))}
				</>
			)}
		</section>
	);
}
