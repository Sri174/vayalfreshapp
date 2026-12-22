"use client";
import { useCallback, useEffect, useState } from "react";
import { Catalogue, type ShopData } from "./catalog";
import { apiFetch } from "./client";
import { Action } from "./forms";
import { InvoiceView } from "./invoice";
import { useLocale } from "./locale";

type Snapshot = ShopData & {
	settings: { notice: string; paused: number };
	incoming: {
		id: number;
		crop: string;
		price: number;
		measure: string;
		kg: number;
	}[];
	orders: {
		id: number;
		items: string;
		address: string;
		phone: string;
		pin: string;
		status: string;
		total: number;
	}[];
	reports: {
		crop: string;
		unit: string;
		sold: number;
		sales: number;
		cost: number;
	}[];
	events: { id: number; oid: number; status: string; created: string }[];
};
export default function Market({ admin }: { admin: boolean }) {
	const { t } = useLocale();
	const [data, set] = useState<Snapshot>();

	const [msg, say] = useState("");
	const [busy, wait] = useState(false);

	const send = useCallback(
		async (body?: object) => {
			wait(true);
			try {
				const r = await apiFetch("/market-api", {
					method: body ? "POST" : "GET",
					headers: { "Content-Type": "application/json", "x-vayal": "1" },
					body: JSON.stringify(body),
					cache: "no-store",
				});
				if (!r.ok) {
					say(
						r.status === 409
							? t(
									"Check delivery coverage, stock and order status. Refresh before retrying.",
								)
							: t("Check your details or sign in again."),
					);
					return false;
				}
				set(await r.json());
				say(
					body
						? Reflect.get(body, "action") === "order"
							? t("Order confirmed. See Orders for tracking.")
							: t("Saved.")
						: "",
				);
				return true;
			} catch {
				say(t("Connection interrupted. Refresh to check the latest status."));
				return false;
			} finally {
				wait(false);
			}
		},
		[t],
	);
	useEffect(() => {
		void send();
	}, [send]);

	const next: Record<string, string> = {
		Received: "Accepted",
		Accepted: "Picking",
		Picking: "Packing",
		Packing: "Packed",
		Packed: "Dispatched",
		Dispatched: "Delivered",
	};
	return (
		<section>
			<h2>{admin ? t("Operations") : t("Today’s harvest")}</h2>
			<button type="button" disabled={busy} onClick={() => send()}>
				{" "}
				{t("Refresh stock and orders")}{" "}
			</button>
			<p role="status">{msg}</p>
			{data && (
				<>
					<strong>{data.settings.notice}</strong>
					{data.settings.paused === 1 && <p>{t("New orders are paused.")}</p>}
					{admin && (
						<>
							<form
								onSubmit={(e) => {
									e.preventDefault();
									const f = new FormData(e.currentTarget);
									send({
										action: "settings",
										notice: f.get("notice"),
										paused: f.has("paused"),
									});
								}}
							>
								<input
									name="notice"
									aria-label={t("Shop announcement")}
									placeholder={t("Shop announcement")}
									maxLength={200}
									defaultValue={data.settings.notice}
								/>
								<label>
									<input
										style={{ width: "auto", minWidth: 0 }}
										type="checkbox"
										name="paused"
										defaultChecked={!!data.settings.paused}
									/>{" "}
									{t("Pause orders")}{" "}
								</label>
								<button disabled={busy} type="submit">
									{" "}
									{t("Update shop")}{" "}
								</button>
							</form>
							<h2>{t("Receive approved harvests")}</h2>
							{!data.incoming.length && (
								<p>
									{" "}
									{t(
										"Approve a farmer offer to receive it here. Refresh after approval.",
									)}{" "}
								</p>
							)}
							{data.incoming.map((i) => (
								<article key={i.id}>
									<b>{i.crop}</b> · {i.kg} {i.measure} {t("at ₹")}
									{i.price}/{i.measure}
									<form
										onSubmit={(e) => {
											e.preventDefault();
											const f = new FormData(e.currentTarget);
											send({
												action: "receive",
												id: i.id,
												qty: Number(f.get("qty")),
												rate: Number(f.get("rate")),
												expires: f.get("expires"),
												grade: f.get("grade"),
											});
										}}
									>
										<label>
											{" "}
											{t("Accepted")} {i.measure}
											<input
												type="number"
												name="qty"
												min={1}
												max={i.kg}
												required
												defaultValue={i.kg}
											/>
										</label>
										<label>
											{" "}
											{t("Retail ₹/")}
											{i.measure}
											<input
												type="number"
												name="rate"
												min={1}
												max={100000}
												required
											/>
										</label>
										<label>
											{" "}
											{t("Sell through")}{" "}
											<input type="date" required name="expires" />
										</label>
										<label>
											{" "}
											{t("Grade")}{" "}
											<select name="grade">
												<option>A</option>
												<option>B</option>
											</select>
										</label>
										<button type="submit" disabled={busy}>
											{" "}
											{t("Receive batch")}{" "}
										</button>
									</form>
								</article>
							))}
						</>
					)}
					<Catalogue admin={admin} data={data} send={send} />
					<h2>{t("Orders")}</h2>
					{!data.orders.length && <p>{t("No orders yet.")}</p>}
					{data.orders.map((o) => (
						<article key={o.id}>
							<b>
								#{o.id} · {t(o.status)}
							</b>{" "}
							· ₹{o.total}
							<p>{o.items}</p>
							{o.status === "Delivered" && <InvoiceView id={o.id} />}
							{admin &&
								["Accepted", "Picking", "Packing"].includes(o.status) && (
									<details>
										<summary>{t("Partial fulfilment")}</summary>
										<p>
											{" "}
											{t(
												"Enter the new quantity to ship. Record customer consent in the reason.",
											)}{" "}
										</p>
										<Action
											send={send}
											action="reduce"
											values={{ id: o.id }}
											fields={{ batch: 1, qty: 1, reason: "" }}
											label={t("Reduce shipment")}
										/>
									</details>
								)}
							{o.address}, {o.pin} · {o.phone}
							{admin && next[o.status] && (
								<button
									type="button"
									disabled={busy}
									onClick={() =>
										send({ action: "change", id: o.id, status: next[o.status] })
									}
								>
									{" "}
									{t("Mark")} {t(next[o.status])}
								</button>
							)}
							{o.status === "Received" && (
								<button
									type="button"
									disabled={busy}
									onClick={() =>
										send({ action: "change", id: o.id, status: "Cancelled" })
									}
								>
									{" "}
									{t("Cancel order")}{" "}
								</button>
							)}
						</article>
					))}
					<h2>{t("Order updates")}</h2>
					{data.events.map((e) => (
						<p key={e.id}>
							#{e.oid} · {e.status} · {e.created} UTC
						</p>
					))}
					{admin && (
						<>
							<h2>{t("Delivered sales")}</h2>
							{data.reports.map((r) => (
								<article key={r.crop + r.unit}>
									{r.crop} · {r.sold} {r.unit} {t("· Sales ₹")}
									{r.sales} {t("· Produce cost ₹")}
									{r.cost} {t("· Gross margin ₹")}
									{r.sales - r.cost}
								</article>
							))}
						</>
					)}
				</>
			)}
		</section>
	);
}
