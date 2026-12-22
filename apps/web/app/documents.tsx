"use client";
import { useState } from "react";
import { apiFetch } from "./client";
import { useLocale } from "./locale";
export function Documents({
	farmer,
	driver,
}: {
	farmer: boolean;
	driver: boolean;
}) {
	const [rows, set] = useState<
		{ id: string; kind: string; owner: number; oid: number }[]
	>([]);
	const [msg, say] = useState("");
	const { ta } = useLocale();
	async function load() {
		const r = await apiFetch("/documents", { cache: "no-store" });
		if (r.ok) set(await r.json());
	}
	async function submit(form: HTMLFormElement, bank: boolean) {
		const body = new FormData(form);
		try {
			const r = await apiFetch(
				bank ? "/bank" : driver ? "/documents/proof" : "/documents/farm",
				{
					method: "POST",
					headers: {
						"x-vayal": "1",
						...(bank ? { "Content-Type": "application/json" } : {}),
					},
					body: bank ? JSON.stringify(Object.fromEntries(body)) : body,
				},
			);
			if (!r.ok) throw Error();
			say(`Saved · ${(await r.json()).id}`);
			form.reset();
			await load();
		} catch {
			say(
				ta
					? "சேமிக்க முடியவில்லை"
					: "Check your access, information and file size.",
			);
		}
	}
	return (
		<details
			onToggle={(e) => {
				if (e.currentTarget.open) void load();
			}}
		>
			<summary>{ta ? "பாதுகாக்கப்பட்ட ஆவணங்கள்" : "Protected documents"}</summary>
			{(farmer || driver) && (
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void submit(e.currentTarget, false);
					}}
				>
					{driver && (
						<input
							name="order"
							required
							type="number"
							min="1"
							aria-label="Assigned order"
							placeholder="Order #"
						/>
					)}
					<label>
						{ta ? "படம்" : "Image"} · JPEG, PNG, WebP ≤ 4 MB
						<input
							required
							name="file"
							type="file"
							accept="image/jpeg,image/png,image/webp"
						/>
					</label>
					<button type="submit">{ta ? "பதிவேற்று" : "Upload"}</button>
				</form>
			)}
			{farmer && (
				<>
					<p>
						{ta
							? "சோதனை விவரங்கள் மட்டும்"
							: "Bank onboarding · use fictional data for local testing."}
					</p>
					<form
						autoComplete="off"
						onSubmit={(e) => {
							e.preventDefault();
							void submit(e.currentTarget, true);
						}}
					>
						<input
							required
							name="holder"
							placeholder="Account holder"
							aria-label="Account holder"
						/>
						<input
							required
							name="ifsc"
							placeholder="IFSC"
							aria-label="IFSC"
							pattern="[A-Z]{4}0[A-Z0-9]{6}"
						/>
						<input
							required
							type="password"
							inputMode="numeric"
							name="account"
							aria-label="Account number"
							placeholder="Account number"
							pattern="[0-9]{6,20}"
						/>
						<button type="submit">
							{ta ? "சேமி" : "Save encrypted details"}
						</button>
					</form>
				</>
			)}
			<p role="status">{msg}</p>
			{rows.map((x) => (
				<article key={x.id}>
					{x.kind} · #{x.owner} · {x.oid} · {x.id}
					<button
						type="button"
						onClick={async () => {
							const r = await apiFetch(`/documents/${x.id}`, {
								cache: "no-store",
							});
							if (!r.ok) {
								say("Access denied");
								return;
							}
							const data = await r.json();
							const href = URL.createObjectURL(
								new Blob(
									[
										x.kind === "bank"
											? data.content
											: Uint8Array.from(atob(data.content), (c) =>
													c.charCodeAt(0),
												),
									],
									{
										type: x.kind === "bank" ? "application/json" : "image/jpeg",
									},
								),
							);
							const a = document.createElement("a");
							a.href = href;
							a.download = x.id + (x.kind === "bank" ? ".json" : ".jpg");
							a.click();
							setTimeout(() => URL.revokeObjectURL(href), 10000);
						}}
					>
						{ta ? "பதிவிறக்கு" : "Download"}
					</button>
				</article>
			))}
		</details>
	);
}
