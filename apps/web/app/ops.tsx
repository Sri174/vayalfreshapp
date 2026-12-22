"use client";
import { useCallback, useEffect, useState } from "react";
import { Channels } from "./channels";
import { apiFetch } from "./client";
import { Documents } from "./documents";
import { Action } from "./forms";
import { useLocale } from "./locale";
import { Reports } from "./reports";

type Rows = Record<string, Array<Record<string, string | number>>>;
export default function Ops({ rights }: { rights: string[] }) {
	const { t } = useLocale();
	const [data, set] = useState<Rows>({});
	const [query, search] = useState("");
	const [limit, more] = useState(20);
	const [start, since] = useState("");
	const [message, say] = useState("");
	const send = useCallback(
		async (d?: object) => {
			try {
				const r = await apiFetch("/operations", {
					method: d ? "POST" : "GET",
					body: JSON.stringify(d),
					headers: { "Content-Type": "application/json", "x-vayal": "1" },
					cache: "no-store",
				});
				if (!r.ok) {
					say(t("Check your permissions, inputs and record status."));
					return false;
				}
				set(await r.json());
				say(d ? t("Saved.") : "");
				return true;
			} catch {
				say(t("Service unavailable."));
				return false;
			}
		},
		[t],
	);
	useEffect(() => {
		void send();
	}, [send]);
	const has = (key: string) => rights.includes(key);
	return (
		<section>
			<h2>{t("Workspace")}</h2>
			<Reports rights={rights} />
			{!has("shop") && (
				<Documents farmer={has("offer")} driver={has("driver")} />
			)}
			<form onSubmit={(e) => e.preventDefault()}>
				<input
					placeholder={t("Search records")}
					aria-label={t("Search records")}
					onChange={(e) => search(e.target.value)}
				/>
				<input
					type="date"
					aria-label={t("Records since")}
					onChange={(e) => since(e.target.value)}
				/>
				<button type="button" onClick={() => more(limit + 20)}>
					{" "}
					{t("Show 20 more")}{" "}
				</button>
			</form>
			<button type="button" onClick={() => send()}>
				{" "}
				{t("Refresh records")}{" "}
			</button>
			<p role="status">{message}</p>
			{has("offer") && (
				<details>
					<summary>{t("Farm profile and next harvest")}</summary>
					<p>
						{" "}
						{t(
							"Use a document reference only. Never enter bank or identity numbers.",
						)}{" "}
					</p>
					<Action
						action="farm"
						send={send}
						fields={{
							name: "",
							address: "",
							village: "",
							district: "",
							state: "",
							location: "",
							details: "",
							document: "",
							harvest: "date",
						}}
						label={t("Submit for verification")}
					/>
				</details>
			)}
			{has("intake") && (
				<details>
					<summary>{t("Inventory controls")}</summary>
					{has("admin") && (
						<Action
							send={send}
							action="warehouse"
							fields={{ name: "" }}
							label={t("Add warehouse")}
						/>
					)}
					<Action
						send={send}
						action="inspect"
						fields={{
							batch: 1,
							weight: 1,
							grade: ["A", "B"],
							quality: ["Passed", "Quarantined", "Rejected"],
							reason: "",
						}}
						label={t("Record inspection")}
					/>
					<Action
						send={send}
						action="transfer"
						fields={{ batch: 1, warehouse: 1 }}
						label={t("Transfer entire batch")}
					/>
					<Action
						send={send}
						action="adjust"
						fields={{
							batch: 1,
							kind: [
								"Damage",
								"Waste",
								"Correction in",
								"Correction out",
								"Return",
							],
							qty: 1,
							reason: "",
						}}
						label={t("Record movement")}
					/>
				</details>
			)}
			{has("driver") && (
				<details>
					<summary>{t("My delivery availability")}</summary>
					<Action
						send={send}
						action="driver"
						fields={{ name: "", pin: "", available: ["Yes", "No"] }}
						label={t("Save availability")}
					/>
					<Action
						send={send}
						action="proof"
						fields={{ order: 1, result: ["Delivered", "Failed"], proof: "" }}
						label={t("Record delivery evidence")}
					/>
				</details>
			)}
			{has("dispatch") && (
				<details>
					<summary>{t("Delivery desk")}</summary>
					<Action
						send={send}
						action="approveDriver"
						fields={{ driver: 1, status: ["Approve", "Suspend"] }}
						label={t("Review driver")}
					/>
					<Action
						send={send}
						action="assign"
						fields={{ order: 1, driver: 1, route: "" }}
						label={t("Assign packed order")}
					/>
				</details>
			)}
			{has("shop") && (
				<Action
					send={send}
					action="case"
					fields={{
						order: 1,
						kind: ["Return", "Dispute", "Partial fulfilment"],
						reason: "",
					}}
					label={t("Open order case")}
				/>
			)}
			{(has("admin") || has("support")) && (
				<Action
					send={send}
					action="resolve"
					fields={{ id: 1, resolution: "" }}
					label={t("Resolve case")}
				/>
			)}
			{has("admin") && (
				<details>
					<summary>{t("Administration")}</summary>
					<Action
						send={send}
						action="supplier"
						fields={{ name: "", contact: "" }}
						label={t("Save supplier")}
					/>
					<Action
						send={send}
						action="flag"
						fields={{ name: ["reviews", "tickets"], enabled: ["Yes", "No"] }}
						label={t("Set feature")}
					/>
					<Action
						send={(d) =>
							confirm(t("Apply this coverage change to every listed PIN?"))
								? send(d)
								: Promise.resolve(false)
						}
						action="bulk"
						fields={{ pins: "", enabled: ["Yes", "No"] }}
						label={t("Update comma-separated PINs")}
					/>
				</details>
			)}
			{has("shop") && (
				<Action
					send={send}
					action="reviewBatch"
					fields={{ batch: 1, stars: 5, comment: "" }}
					label={t("Review delivered batch")}
				/>
			)}
			{has("admin") && (
				<details>
					<summary>{t("Publish or edit web release")}</summary>
					<p>
						{" "}
						{t(
							"Reuse the platform and build to edit. Publish after deploying the version.",
						)}{" "}
					</p>
					<Action
						action="release"
						send={send}
						fields={{
							platform: ["shop", "staff", "farmer", "admin"],
							latest: "1.0.0",
							minimum: "1.0.0",
							build: 1,
							notes: "",
							kind: ["Optional", "Recommended", "Mandatory", "Maintenance"],
							publish: "date",
							enabled: ["No", "Yes"],
						}}
						label={t("Save release")}
					/>
				</details>
			)}
			<details>
				<summary>{t("Notification preferences")}</summary>
				<Channels />
				<Action
					send={send}
					action="consent"
					fields={{ marketing: ["No", "Yes"] }}
					label={t("Save promotional consent")}
				/>
				{has("admin") && (
					<Action
						send={send}
						action="announcement"
						fields={{ campaign: "", message: "" }}
						label={t("Publish to opted-in inboxes")}
					/>
				)}
			</details>
			{has("report") && (
				<details>
					<summary>{t("Financial reports · whole INR")}</summary>
					<p>
						{" "}
						{t(
							"Delivered sales only. Missing delivery costs count as zero. These are operating estimates.",
						)}{" "}
					</p>
					<Action
						action="deliveryCost"
						send={send}
						fields={{ order: 1, cost: 0 }}
						label={t("Record delivery cost")}
					/>
					<a
						download="vayal-reports.json"
						href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({ orders: data.financials, products: data.salesByProduct, inventory: data.valuation, losses: data.losses, procurement: data.statements }))}`}
					>
						{" "}
						{t("Download reports")}{" "}
					</a>
				</details>
			)}
			{has("intake") && (
				<details>
					<summary>{t("Split batch")}</summary>
					<Action
						send={send}
						action="split"
						fields={{ batch: 1, warehouse: 2, qty: 1 }}
						label={t("Move part of batch")}
					/>
				</details>
			)}
			{has("intake") && (
				<Action
					send={send}
					action="returnStock"
					fields={{ caseId: 1, batch: 1, qty: 1 }}
					label="Receive return and quarantine batch"
				/>
			)}
			{has("dispatch") && (
				<details>
					<summary>Delivery boundary</summary>
					<p>
						Paste a closed JSON ring of [longitude, latitude] points. Leave
						empty for PIN only.
					</p>
					<Action
						fields={{ pin: "", ring: "?" }}
						action="polygon"
						send={async (d) => {
							const r = await apiFetch("/polygon", {
								method: "POST",
								headers: { "Content-Type": "application/json", "x-vayal": "1" },
								body: JSON.stringify(d),
							});
							say(r.ok ? "Zone saved" : "Check polygon and PIN");
							return r.ok;
						}}
						label="Save delivery polygon"
					/>
				</details>
			)}
			{(has("procure") || has("intake")) && (
				<details>
					<summary>Supplier purchasing</summary>
					{has("procure") && (
						<Action
							send={send}
							action="supplierOrder"
							fields={{ supplier: 1, product: "", qty: 1, rate: 1 }}
							label="Request supplier stock"
						/>
					)}
					<Action
						send={send}
						action="supplierDecision"
						fields={{
							id: 1,
							status: has("admin")
								? ["Approved", "Declined", "Received"]
								: ["Received"],
						}}
						label="Update supplier order"
					/>
				</details>
			)}
			{Object.entries(data)
				.filter(([, items]) => items.length)
				.map(([name, items]) => (
					<details key={name}>
						<summary>
							{t(name)} · {items.length}
						</summary>
						{items
							.filter(
								(x) =>
									(!start || !x.created || String(x.created) >= start) &&
									JSON.stringify(x).toLowerCase().includes(query.toLowerCase()),
							)
							.slice(0, limit)
							.map((x) => (
								<article key={JSON.stringify(x)}>
									{name === "itinerary" && (
										<a
											target="_blank"
											rel="noreferrer"
											href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(x.location).split(",")[1])}&mlon=${encodeURIComponent(String(x.location).split(",")[0])}`}
										>
											Open stop in OpenStreetMap ↗
										</a>
									)}
									{Object.entries(x).map(([k, v]) => (
										<span key={k}>
											{t(k)} · <b>{v}</b>{" "}
										</span>
									))}
									{name === "inbox" && !x.seen && (
										<button
											type="button"
											onClick={() => send({ action: "read", id: x.id })}
										>
											{" "}
											{t("Mark read")}{" "}
										</button>
									)}
									{name === "farms" && has("procure") && (
										<Action
											send={send}
											action="verify"
											values={{ id: x.uid }}
											fields={{ status: ["Verified", "Rejected"] }}
											label={t("Review")}
										/>
									)}
									{name === "proposals" && (
										<Action
											send={send}
											action="purchase"
											values={{ offer: x.id }}
											fields={{
												qty: Number(x.kg),
												price: Number(x.price),
												due: "date",
											}}
											label={t("Request purchase")}
										/>
									)}
									{name === "purchases" &&
										has("offer") &&
										x.status === "Requested" && (
											<Action
												send={send}
												action="answer"
												values={{ id: x.id }}
												fields={{ status: ["Accepted", "Declined"] }}
												label={t("Respond")}
											/>
										)}
								</article>
							))}
					</details>
				))}
		</section>
	);
}
