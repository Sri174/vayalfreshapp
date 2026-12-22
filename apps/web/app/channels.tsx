"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./client";
import { Action } from "./forms";
export function Channels() {
	const [data, set] = useState<{
		channels: string[];
		key: string;
		templates: { channel: string; body: string }[];
		logs: { id: number; status: string; created: string }[];
	}>();
	const [msg, say] = useState("");
	const send = useCallback(async (d?: object) => {
		try {
			const r = await apiFetch("/notifications", {
				method: d ? "POST" : "GET",
				headers: { "Content-Type": "application/json", "x-vayal": "1" },
				body: JSON.stringify(d),
			});
			if (!r.ok) throw Error();
			set(await r.json());
			say(d ? "Saved. Live delivery needs a configured worker." : "");
			return true;
		} catch {
			say("Could not update preferences");
			return false;
		}
	}, []);
	useEffect(() => {
		void send();
	}, [send]);
	if (!data) return <p>{msg}</p>;
	return (
		<>
			<p role="status">{msg}</p>
			<Action
				action="email"
				send={send}
				fields={{ target: "" }}
				label="Opt in with email address"
			/>
			{data.key && (
				<button
					type="button"
					onClick={async () => {
						try {
							const registration = await navigator.serviceWorker.ready;
							const target = await registration.pushManager.subscribe({
								userVisibleOnly: true,
								applicationServerKey: data.key,
							});
							await send({ action: "push", target });
						} catch {
							say("Browser notifications unavailable.");
						}
					}}
				>
					Enable browser notifications
				</button>
			)}
			{data.channels.map((channel) => (
				<button
					key={channel}
					type="button"
					onClick={() => send({ action: "remove", channel })}
				>
					Disable {channel}
				</button>
			))}
			{data.templates.map((x) => (
				<Action
					key={x.channel}
					action="template"
					values={{ channel: x.channel }}
					fields={{ body: x.body }}
					label={`Save ${x.channel} template`}
					send={send}
				/>
			))}
			{data.logs.map((l) => (
				<p key={l.id}>
					{l.created} · {l.status}
				</p>
			))}
		</>
	);
}
