"use client";
import { useState } from "react";
import { apiFetch } from "./client";
export function Reports({ rights }: { rights: string[] }) {
	const [page, set] = useState(1),
		[next, more] = useState(false),
		[items, list] = useState<Record<string, unknown>[]>([]);
	const [msg, say] = useState("");
	const choices = [
		["admin", "audit"],
		["report", "sales"],
		["intake", "movements"],
		["procure", "suppliers"],
		["admin", "access"],
	].filter(([key]) => rights.includes(key));
	const [name, choose] = useState(choices[0]?.[1] || ""),
		[start, since] = useState("");
	if (!choices.length) return null;
	async function load(p: number) {
		const r = await apiFetch(
			`/reports?${new URLSearchParams({ page: String(p), report: name, since: start })}`,
			{ cache: "no-store" },
		);
		if (!r.ok) {
			say("Report unavailable. Access logs require a super administrator.");
			list([]);
			return;
		}
		const data = await r.json();
		set(p);
		more(data.more);
		list(data.rows);
		say(data.rows.length ? "" : "No records");
	}
	return (
		<details>
			<summary>Report archive</summary>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					load(1);
				}}
			>
				<select
					aria-label="Report"
					value={name}
					onChange={(e) => {
						choose(e.target.value);
						list([]);
					}}
				>
					{choices.map(([, key]) => (
						<option key={key}>{key}</option>
					))}
				</select>
				<input
					type="date"
					aria-label="Start date"
					value={start}
					onChange={(e) => since(e.target.value)}
				/>
				<button type="submit">View report</button>
			</form>
			<p role="status">{msg}</p>
			{items.map((x) => (
				<article key={String(x.id)}>
					{Object.entries(x).map(([k, v]) => (
						<span key={k}>
							{k} · {String(v ?? "")}{" "}
						</span>
					))}
				</article>
			))}
			<button type="button" disabled={page <= 1} onClick={() => load(page - 1)}>
				Previous
			</button>{" "}
			{page}{" "}
			<button type="button" disabled={!next} onClick={() => load(page + 1)}>
				Next
			</button>
		</details>
	);
}
