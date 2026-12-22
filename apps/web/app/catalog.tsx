"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "./client";
import { Action, type Send } from "./forms";
import { useLocale } from "./locale";
import { Harvest, pathFor, Story } from "./photography";
export type Product = {
	id: number;
	crop: string;
	description: string;
	category: string;
	unit: string;
	rate: number;
	photo: string;
	origin: string;
	available: number;
	seasonal: number;
	discount: number;
	tax: number;
	expires: string;
	grade: string;
	sold: number;
};
export type ShopData = {
	cart: { batch: number; qty: number }[];
	stock: Product[];
	profile?: { name: string };
	tickets: { id: number; message: string; reply: string }[];
	saved: number[];
	addresses: { id: number; address: string; pin: string }[];
	coupons: {
		code: string;
		percent: number;
		enabled: number;
		expires: string;
	}[];
	zones: { pin: string; fee: number; slot: string; polygon: string }[];
	summary?: {
		subtotal: number;
		total: number;
		fee: number;
		discount: number;
		tax: number;
	};
};
export function HomeCatalog() {
	const { t } = useLocale();
	const [rows, set] = useState<Product[]>([]);
	useEffect(() => {
		apiFetch("/catalog", { cache: "no-store" })
			.then((r) => r.json())
			.then((x) => {
				if (Array.isArray(x)) set(x);
			})
			.catch(() => {});
	}, []);
	return (
		<section aria-label={t("From the harvest")} className="desk">
			<h2>{t("From the harvest")}</h2>
			<Harvest />
			<p>{[...new Set(rows.map((x) => x.category))].join(" · ")}</p>
			{rows.slice(0, 6).map((p) => (
				<article key={p.id}>
					<b>{p.crop}</b> · ₹{p.rate}/{p.unit}{" "}
					{p.seasonal ? t("· In season") : ""} {p.sold ? t("· Popular") : ""}{" "}
					{p.discount ? ` · ${p.discount}% off` : ""}
				</article>
			))}
			{!rows.length && <p>{t("No batches listed right now.")}</p>}
			<Link href="/shop">{t("Browse the farm shop →")}</Link>
			<Story />
			<h2>{t("About Vayal Fresh")}</h2>
			<p>
				{" "}
				{t(
					"Lunora Ventures Private Limited connects farms with neighbourhoods. Each listed batch carries its grade and sell-through date.",
				)}{" "}
			</p>
			<details>
				<summary>{t("Help and contact")}</summary>
				{t(
					"Sign in to the shop and open Help to contact our team about an order.",
				)}{" "}
			</details>
			<details>
				<summary>{t("Privacy · local testing")}</summary>
				{t(
					"Test phone numbers, addresses, orders and ticket messages are stored on this computer. Use fictional details only.",
				)}{" "}
			</details>
			<details>
				<summary>{t("Terms and cancellations")}</summary>
				{t(
					"This local shop records test orders only. Cancel before packing. No payments or refunds are processed.",
				)}{" "}
			</details>
		</section>
	);
}
export function Catalogue({
	admin,
	data,
	send,
}: {
	admin: boolean;
	data: ShopData;
	send: Send;
}) {
	const { t } = useLocale();
	const [answer, respond] = useState("");
	const { ta } = useLocale();
	const [filter, find] = useState("");
	const [category, choose] = useState("");
	const [wishlist, toggle] = useState(false);
	const [cart, set] = useState<Record<number, number>>(() =>
		Object.fromEntries(data.cart.map((x) => [x.batch, x.qty])),
	);
	const [pin, zone] = useState("");
	const [address, deliver] = useState("");
	const [coupon, apply] = useState("");
	const [location, locate] = useState("");
	const [slot, book] = useState("");
	const [review, confirm] = useState("");
	const ref = useRef("");
	const items = data.stock
		.filter((p) => cart[p.id] > 0)
		.map((p) => ({ id: p.id, qty: cart[p.id] }));
	const signature = JSON.stringify({
		items,
		address,
		pin,
		slot,
		coupon,
		location,
	});
	const q = data.summary;
	const slots =
		data.zones
			.find((x) => x.pin === pin)
			?.slot.split("|")
			.filter(Boolean) ?? [];
	return (
		<>
			{admin ? (
				<details>
					<summary>{t("Delivery charges, slots and coupons")}</summary>
					<Action
						action="allocation"
						send={send}
						fields={{ rule: ["FEFO", "FIFO", "Manual"] }}
						label={t("Set batch allocation")}
					/>
					<Action
						action="coupon"
						send={send}
						fields={{
							code: "",
							percent: 10,
							expires: "date",
							enabled: ["Yes", "No"],
						}}
						label={t("Save coupon")}
					/>
					{data.zones.map((x) => (
						<article key={x.pin}>
							{x.pin} {t("· Separate slots with |")}{" "}
							<Action
								send={send}
								action="zone"
								values={{ pin: x.pin }}
								fields={{ fee: x.fee, slot: x.slot || "?" }}
								label={t("Update zone")}
							/>
						</article>
					))}
				</details>
			) : (
				<details>
					<summary>
						{t("Profile and addresses ·")} {data.profile?.name}
					</summary>
					<Action
						send={send}
						action="profile"
						fields={{ name: data.profile?.name || "" }}
						label={t("Save profile")}
					/>
					<Action
						send={send}
						action="address"
						fields={{ address: "", pin: "" }}
						label={t("Save address")}
					/>
					{data.addresses.map((a) => (
						<article key={a.id}>
							{a.address} {a.pin}
							<button
								type="button"
								onClick={() => send({ action: "forget", id: a.id })}
							>
								{" "}
								{t("Remove")}{" "}
							</button>
						</article>
					))}
				</details>
			)}
			<details>
				<summary>{t("Help · support requests")}</summary>
				{!admin && (
					<>
						<Action
							send={async (data) => {
								try {
									const r = await apiFetch("/help", {
										method: "POST",
										body: JSON.stringify({ ...data, ta }),
										headers: {
											"Content-Type": "application/json",
											"x-vayal": "1",
										},
									});
									if (!r.ok) throw Error();
									respond((await r.json()).answer);
									return true;
								} catch {
									respond("Please try again");
									return false;
								}
							}}
							fields={{ question: "" }}
							action="help"
							label={ta ? "கேள்" : "Ask about a PIN or order"}
						/>
						<p role="status">{answer}</p>
					</>
				)}
				{!admin && (
					<Action
						send={send}
						action="ticket"
						fields={{ message: "" }}
						label={t("Contact support")}
					/>
				)}
				{data.tickets.map((ticket) => (
					<article key={ticket.id}>
						#{ticket.id} · {ticket.message}
						<p>{ticket.reply || "Awaiting reply"}</p>
						{admin && (
							<Action
								send={send}
								action="reply"
								values={{ id: ticket.id }}
								fields={{ message: "" }}
								label={t("Reply")}
							/>
						)}
					</article>
				))}
			</details>
			<h2>{t("Produce")}</h2>
			{!!data.cart.length && (
				<button
					type="button"
					onClick={() => {
						set({});
						send({ action: "cart", items: [] });
					}}
				>
					{" "}
					{t("Clear saved basket")}{" "}
				</button>
			)}
			{data.coupons.map((c) => (
				<p key={c.code}>
					{c.code} · {c.percent}
					{t("% off through")} {c.expires} {c.enabled ? "" : t("(disabled)")}
				</p>
			))}
			<form onSubmit={(e) => e.preventDefault()}>
				<input
					type="search"
					placeholder={t("Find produce")}
					aria-label={t("Search")}
					value={filter}
					onChange={(e) => find(e.target.value)}
				/>
				<select
					aria-label={t("Category")}
					onChange={(e) => choose(e.target.value)}
				>
					<option value="">{t("All categories")}</option>
					{[...new Set(data.stock.map((x) => x.category))].map((x) => (
						<option key={x}>{x}</option>
					))}
				</select>
				{!admin && (
					<button type="button" onClick={() => toggle(!wishlist)}>
						{wishlist ? t("All produce") : t("Wishlist")}
					</button>
				)}
			</form>
			{!data.stock.length && <p>{t("No batches available.")}</p>}
			{data.stock
				.filter(
					(p) =>
						(!category || category === p.category) &&
						p.crop.toLowerCase().includes(filter.toLowerCase()) &&
						(!wishlist || data.saved.includes(p.id)),
				)
				.map((p) => (
					<article key={p.id}>
						{(p.photo || pathFor(p.crop)) && (
							<Image
								width={130}
								height={100}
								src={p.photo || pathFor(p.crop)}
								alt={p.crop}
							/>
						)}
						<b>{p.crop}</b> · ₹{p.rate}/{p.unit} · {p.available} {p.unit}{" "}
						{t("left")}{" "}
						{p.discount > 0 && (
							<strong>
								{p.discount}
								{t("% off")}
							</strong>
						)}
						<details>
							<summary>
								{" "}
								{t("Batch #")}
								{p.id} · {p.category}
							</summary>
							{p.description} {p.origin} {t("· Grade")} {p.grade}{" "}
							{t("· Sell through")} {p.expires} {t("· Tax")} {p.tax}%
						</details>
						{admin ? (
							<Action
								send={async (d) =>
									send({ ...d, seasonal: Reflect.get(d, "seasonal") === "Yes" })
								}
								action="product"
								values={{ id: p.id }}
								fields={{
									category: p.category,
									description: p.description || "",
									unit: p.unit,
									photo: p.photo || "?",
									origin: p.origin || "?",
									discount: p.discount,
									tax: p.tax,
									seasonal: p.seasonal ? ["Yes", "No"] : ["No", "Yes"],
								}}
								label={t("Save listing")}
							/>
						) : (
							<>
								<button
									type="button"
									onClick={() => send({ action: "save", id: p.id })}
								>
									{data.saved.includes(p.id)
										? t("Remove from wishlist")
										: t("Save")}
								</button>
								<label>
									{" "}
									{t("Quantity")}{" "}
									<input
										type="number"
										min={0}
										max={Math.min(500, p.available)}
										value={cart[p.id] || 0}
										onChange={(e) =>
											set({ ...cart, [p.id]: Number(e.target.value) })
										}
									/>
								</label>
							</>
						)}
					</article>
				))}
			{items.length > 0 && (
				<>
					<h2>{t("Basket")}</h2>
					<button type="button" onClick={() => send({ action: "cart", items })}>
						{" "}
						{t("Save basket for later")}{" "}
					</button>
					{items.map((x) => (
						<p key={x.id}>
							{data.stock.find((p) => p.id === x.id)?.crop} × {x.qty}{" "}
							<button type="button" onClick={() => set({ ...cart, [x.id]: 0 })}>
								{" "}
								{t("Remove")}{" "}
							</button>
						</p>
					))}
					{data.addresses.map((a) => (
						<button
							type="button"
							key={a.id}
							onClick={() => {
								zone(a.pin);
								book("");
								deliver(a.address);
							}}
						>
							{a.address}
						</button>
					))}
					<form
						onSubmit={async (e) => {
							e.preventDefault();
							if (!q || signature !== review) {
								if (
									await send({
										action: "quote",
										items,
										pin,
										slot,
										coupon,
										location,
									})
								) {
									confirm(signature);
									ref.current = crypto.randomUUID();
								}
							} else if (
								await send({
									action: "order",
									items,
									pin,
									slot,
									address,
									ref: ref.current,
									location,
									expected: q.total,
									coupon,
								})
							) {
								set({});
								confirm("");
							}
						}}
					>
						<input
							required
							minLength={8}
							value={address}
							onChange={(e) => deliver(e.target.value)}
							placeholder={t("Delivery address")}
							aria-label={t("Address")}
						/>
						<input
							required
							pattern="[1-9][0-9]{5}"
							value={pin}
							onChange={(e) => {
								zone(e.target.value);
								book("");
							}}
							placeholder={t("PIN code")}
							aria-label={t("PIN")}
						/>
						<input
							placeholder={t("Coupon (best offer applies)")}
							aria-label={t("Coupon")}
							value={coupon}
							onChange={(e) => apply(e.target.value)}
						/>
						{data.zones.some((x) => x.pin === pin && x.polygon) && (
							<>
								<input
									aria-label="Longitude, latitude"
									required
									value={location}
									onChange={(e) => locate(e.target.value)}
									placeholder="Longitude, latitude"
								/>
								<button
									type="button"
									onClick={() =>
										navigator.geolocation.getCurrentPosition((p) =>
											locate([p.coords.longitude, p.coords.latitude].join(",")),
										)
									}
								>
									Use location
								</button>
							</>
						)}
						{slots.length > 0 && (
							<select
								required
								aria-label={t("Delivery slot")}
								value={slot}
								onChange={(e) => book(e.target.value)}
							>
								<option value="">{t("Select slot")}</option>
								{slots.map((s) => (
									<option key={s}>{s}</option>
								))}
							</select>
						)}
						{q && signature === review && (
							<p>
								{" "}
								{t("Subtotal ₹")}
								{q.subtotal} {t("− discount ₹")}
								{q.discount} {t("+ tax ₹")}
								{q.tax} {t("+ delivery ₹")}
								{q.fee} = ₹{q.total}
								{t(". No payment collected.")}{" "}
							</p>
						)}
						<button type="submit">
							{q && signature === review
								? t("Confirm order")
								: t("Review total")}
						</button>
					</form>
				</>
			)}
		</>
	);
}
