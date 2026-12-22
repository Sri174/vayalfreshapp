"use client";
import { useState } from "react";
import { apiFetch } from "./client";

type Invoice = {
	number: string;
	issued: string;
	items: {
		item: string;
		quantity: number;
		price: number;
		unit: string;
		gross: number;
	}[];
	total: number;
	discount: number;
	tax: number;
	fee: number;
	variance: number;
};
export function InvoiceView({ id }: { id: number }) {
	const [data, set] = useState<Invoice>();
	const [failed, fail] = useState(false);
	return (
		<details
			onToggle={async (e) => {
				if (e.currentTarget.open)
					try {
						const r = await apiFetch(`/invoice/${id}`);
						if (!r.ok) throw Error();
						set(await r.json());
						fail(false);
					} catch {
						fail(true);
					}
			}}
		>
			<summary>Order statement · ₹</summary>
			{failed && <p>Statement unavailable</p>}
			{data && (
				<section className="invoice">
					<h2>Vayal Fresh · {data.number}</h2>
					<p>{data.issued} UTC · Order summary only. No payment recorded.</p>
					{data.items.map((x, i) => (
						<p key={`${x.item}-${String(i)}`}>
							{x.item} · {x.quantity} {x.unit} × ₹{x.price} = ₹{x.gross}
						</p>
					))}
					<p>
						Discount ₹{data.discount} · Tax ₹{data.tax} · Delivery ₹{data.fee}
					</p>
					<b>Total ₹{data.total}</b>
					{data.variance !== 0 ? (
						<p>Reconciliation required.</p>
					) : (
						<button type="button" onClick={() => window.print()}>
							Print or save PDF
						</button>
					)}
				</section>
			)}
		</details>
	);
}
