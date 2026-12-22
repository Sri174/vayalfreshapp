"use client";
import Link from "next/link";
import { useState } from "react";
import { Access, account, Security } from "../access";
import { apiFetch } from "../client";
import { useLocale } from "../locale";
import Ops from "../ops";
export default function Staff() {
	const { t } = useLocale();
	const [rows, set] =
		useState<Record<string, Record<string, string | number>[]>>();
	const [error, say] = useState("");
	async function load() {
		try {
			const r = await apiFetch("/work", { cache: "no-store" });
			if (!r.ok) throw Error();
			set(await r.json());
			say("");
		} catch {
			set(undefined);
			say(t("Unable to load your workspace. Sign in again."));
		}
	}
	return (
		<section className="desk">
			<Link href="/">{t("← Vayal Fresh")}</Link>
			<h1>{t("Staff")}</h1>
			<p role="status">{error}</p>
			{rows ? (
				<>
					<button type="button" onClick={load}>
						{" "}
						{t("Refresh")}{" "}
					</button>
					<button
						type="button"
						onClick={async () => {
							if ((await account({ action: "logout" })).ok) set(undefined);
						}}
					>
						{" "}
						{t("Sign out")}{" "}
					</button>
					<Security />
					<Ops
						rights={[
							...(rows.Sales ? ["report"] : []),
							...(rows.Offers ? ["procure"] : []),
							...(rows.Orders ? ["support"] : []),
							...(rows.Deliveries
								? rows.Areas
									? ["dispatch"]
									: ["driver"]
								: []),
							...(rows.Batches ? ["intake"] : []),
						]}
					/>
					{Object.entries(rows).map(([name, items]) => (
						<section key={name}>
							<h2>{name}</h2>
							{!items.length && <p>{t("No records.")}</p>}
							{items.map((item) => (
								<article key={JSON.stringify(item)}>
									{Object.entries(item).map(([k, v]) => (
										<span key={k}>
											{k} · {v}{" "}
										</span>
									))}
								</article>
							))}
						</section>
					))}
				</>
			) : (
				<Access kind="staff" done={load} />
			)}
		</section>
	);
}
