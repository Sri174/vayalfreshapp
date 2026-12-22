"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "./client";
import { useLocale } from "./locale";
export default function Release() {
	const { t } = useLocale();
	const path = usePathname();
	useEffect(() => {
		if (
			!("serviceWorker" in navigator) ||
			process.env.NODE_ENV !== "production"
		)
			return;
		const controlled = !!navigator.serviceWorker.controller;
		const notify = (event: MessageEvent) => {
			if (controlled && event.data?.type === "vf-updated")
				set(
					(current) =>
						current ?? {
							kind: "Optional",
							notes: "Reload to use the new website",
							latest: "",
						},
				);
		};
		navigator.serviceWorker.addEventListener("message", notify);
		navigator.serviceWorker
			.register(
				`/worker.js?v=${process.env.NEXT_PUBLIC_WEB_VERSION || "1.0.0"}`,
				{ updateViaCache: "none" },
			)
			.catch(() => console.warn("Update service unavailable"));
		return () => navigator.serviceWorker.removeEventListener("message", notify);
	}, []);
	const [row, set] = useState<{
		kind: string;
		notes: string;
		latest: string;
	}>();
	useEffect(() => {
		const app = ["admin", "farmer", "staff"].includes(path.split("/")[1])
			? path.split("/")[1]
			: "shop";
		const controller = new AbortController();
		set(undefined);
		apiFetch(
			`/releases/${app}/${process.env.NEXT_PUBLIC_WEB_VERSION || "1.0.0"}`,
			{ signal: controller.signal, cache: "no-store" },
		)
			.then((r) => {
				if (!r.ok) throw Error();
				return r.json();
			})
			.then((x) => {
				if (!controller.signal.aborted && x.kind !== "Current") set(x);
			})
			.catch(() => {
				if (!controller.signal.aborted)
					console.warn("Release service unavailable");
			});
		return () => controller.abort();
	}, [path]);
	if (!row) return null;
	const locked = row.kind === "Mandatory" || row.kind === "Maintenance";
	return (
		<dialog
			ref={(node) => {
				if (node && !node.open) node.showModal();
			}}
			onCancel={(e) => {
				if (locked) e.preventDefault();
				else set(undefined);
			}}
		>
			<h2>
				{row.kind === "Maintenance"
					? t("Maintenance")
					: locked
						? t("Update required")
						: t("New update available")}
			</h2>
			<p>
				{row.latest} · {row.notes}
			</p>
			<button type="button" onClick={() => location.reload()}>
				{" "}
				{t("Reload latest version")}{" "}
			</button>
			{!locked && (
				<button type="button" onClick={() => set(undefined)}>
					{" "}
					{t("Later")}{" "}
				</button>
			)}
		</dialog>
	);
}
