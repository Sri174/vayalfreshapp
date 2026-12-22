"use client";
import { useState } from "react";
import { apiFetch } from "./client";
import { useLocale } from "./locale";
export function account(data: object, path = "/account") {
	return apiFetch(path, {
		method: "POST",
		headers: { "Content-Type": "application/json", "x-vayal": "1" },
		body: JSON.stringify(data),
	});
}
export function Access({ kind, done }: { kind: string; done: () => void }) {
	const { t } = useLocale();
	const [mode, setMode] = useState("login");
	const [error, set] = useState("");
	const [busy, wait] = useState(false);
	const [phone, number] = useState("");
	const register = mode === "register";
	async function run(data: object, path: string) {
		wait(true);
		try {
			const r = await account(data, path);
			if (!r.ok) {
				set(
					r.status === 429
						? t("Please wait before trying again.")
						: r.status === 503
							? t("SMS delivery unavailable. Please try later.")
							: t(
									"Check your phone, password, invitation and verification code.",
								),
				);
				return;
			}
			if (path === "/challenge") {
				set(
					(await r.json()).local
						? t("Local test code 246810 · valid for five minutes")
						: t("Enter the code sent to your mobile within five minutes."),
				);
				return;
			}
			if (mode === "reset") {
				setMode("login");
				set(t("Password changed. Request a new sign-in code."));
				return;
			}
			const { role } = await r.json();
			if (
				role === kind ||
				(kind === "admin" && role === "superadmin") ||
				(kind === "staff" &&
					!["admin", "superadmin", "farmer", "customer"].includes(role))
			)
				done();
			else {
				await account({ action: "logout" });
				set(t("Open the portal for your role."));
			}
		} catch {
			set(t("Service unavailable."));
		} finally {
			wait(false);
		}
	}
	return (
		<>
			<form
				key={mode}
				onSubmit={(e) => {
					e.preventDefault();
					run(
						{
							role: kind,
							...Object.fromEntries(new FormData(e.currentTarget)),
							action: mode,
						},
						"/account",
					);
				}}
			>
				<input
					name="phone"
					value={phone}
					onChange={(e) => number(e.target.value)}
					type="tel"
					required
					pattern="[6-9][0-9]{9}"
					aria-label={t("Mobile number")}
					placeholder={t("Mobile number")}
				/>
				<button
					type="button"
					disabled={busy || !/^[6-9]\d{9}$/.test(phone)}
					onClick={() => run({ phone, purpose: mode }, "/challenge")}
				>
					{" "}
					{t("Send code")}{" "}
				</button>
				<input
					type="text"
					name="code"
					inputMode="numeric"
					autoComplete="one-time-code"
					pattern="[0-9]{6}"
					required
					placeholder={t("6-digit code")}
					aria-label={t("Verification code")}
				/>
				<input
					type="password"
					name="password"
					minLength={12}
					maxLength={128}
					required
					autoComplete={mode === "login" ? "current-password" : "new-password"}
					aria-label={t("Password")}
					placeholder={
						mode === "reset"
							? t("New password (12+)")
							: t("Password (12+ characters)")
					}
				/>
				{register && kind !== "customer" && (
					<input
						name="key"
						type="password"
						required
						placeholder={t("Invitation key")}
						aria-label={t("Invitation key")}
					/>
				)}
				{register && kind === "admin" && (
					<select name="role" aria-label={t("Administrator level")}>
						<option value="admin">{t("Administrator")}</option>
						<option value="superadmin">{t("Super administrator")}</option>
					</select>
				)}
				<button type="submit" disabled={busy}>
					{register
						? t("Register")
						: mode === "login"
							? t("Sign in")
							: t("Reset password")}
				</button>
			</form>
			<p role="status">{error}</p>
			{Object.entries({
				login: "Sign in",
				register: "Create an account",
				reset: "Forgot password?",
			})
				.filter(([k]) => k !== mode && !(kind === "staff" && k === "register"))
				.map(([k, label]) => (
					<button
						type="button"
						key={k}
						disabled={busy}
						onClick={() => {
							setMode(k);
							set("");
						}}
					>
						{t(label)}
					</button>
				))}
		</>
	);
}
type Info = {
	role: string;
	sessions: { sid: string; device: string; current: number; expires: number }[];
	users: { id: number; phone: string; role: string; active: number }[];
	roles: string[];
	permissions: string[];
};
export function Security() {
	const { t } = useLocale();
	const [info, show] = useState<Info>();
	const [msg, say] = useState("");
	async function refresh(data?: object) {
		try {
			if (data && !(await account(data, "/security")).ok) {
				say(t("Change refused."));
				return;
			}
			const r = await apiFetch("/security", { cache: "no-store" });
			if (!r.ok) {
				location.reload();
				return;
			}
			show(await r.json());
			say("");
		} catch {
			say(t("Service unavailable."));
		}
	}
	return (
		<details>
			<summary>{t("Account security")}</summary>
			<button type="button" onClick={() => refresh()}>
				{" "}
				{t("View devices and permissions")}{" "}
			</button>
			<button
				type="button"
				onClick={async () => {
					if ((await account({ action: "rotate" })).ok) await refresh();
				}}
			>
				{" "}
				{t("Renew session")}{" "}
			</button>
			<button
				type="button"
				onClick={async () => {
					if ((await account({ action: "revoke" })).ok) location.reload();
				}}
			>
				{" "}
				{t("Sign out everywhere")}{" "}
			</button>
			<p role="status">{msg}</p>
			{info && (
				<>
					<p>
						{info.role} · {info.permissions.join(", ")}
					</p>
					{info.sessions.map((s) => (
						<article key={s.sid}>
							{s.device} {t("· Expires")} {new Date(s.expires).toLocaleString()}{" "}
							{s.current ? (
								" · This device"
							) : (
								<button
									type="button"
									onClick={() => refresh({ action: "end", sid: s.sid })}
								>
									{" "}
									{t("Sign out device")}{" "}
								</button>
							)}
						</article>
					))}
					{info.users.map((u) => (
						<form
							key={u.id}
							onSubmit={(e) => {
								e.preventDefault();
								const f = new FormData(e.currentTarget);
								refresh({
									action: "staff",
									id: u.id,
									role: f.get("role"),
									active: f.has("active"),
								});
							}}
						>
							{u.phone}
							<select name="role" aria-label={t("Role")} defaultValue={u.role}>
								{info.roles.map((r) => (
									<option key={r}>{r}</option>
								))}
							</select>
							<label>
								<input
									type="checkbox"
									name="active"
									defaultChecked={!!u.active}
								/>{" "}
								{t("Active")}{" "}
							</label>
							<button type="submit">{t("Save access")}</button>
						</form>
					))}
					{info.role !== "superadmin" && (
						<button
							type="button"
							onClick={() => {
								if (
									confirm(
										t("Deactivate this account and sign out all devices?"),
									)
								)
									refresh({ action: "deactivate" });
							}}
						>
							{" "}
							{t("Deactivate account")}{" "}
						</button>
					)}
				</>
			)}
		</details>
	);
}
