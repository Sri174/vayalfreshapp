"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { HomeCatalog } from "./catalog";
import { apiFetch } from "./client";
import { useLocale } from "./locale";
export default function Home() {
	const { ta, language } = useLocale();
	const [message, set] = useState("");
	const [busy, wait] = useState(false);
	return (
		<>
			<header lang={ta ? "ta" : "en"}>
				Vayal <i>Fresh</i>
				<nav>
					<button
						type="button"
						onClick={() => {
							language(!ta);
							set("");
						}}
					>
						{ta ? "English" : "தமிழ்"}
					</button>
					<Link href="/shop">{ta ? "கடை" : "Shop"}</Link> ·
					<Link href="/farmer">{ta ? "விவசாயி" : "Farmer portal"}</Link> ·{" "}
					<Link href="/admin">{ta ? "நிர்வாகம்" : "Admin portal"}</Link>·{" "}
					<Link href="/staff">{ta ? "ஊழியர்கள்" : "Staff"}</Link>
				</nav>
			</header>
			<main className="hero" lang={ta ? "ta" : "en"}>
				<section>
					<strong lang="ta">வணக்கம்!</strong>
					<h1>
						{ta ? "வயலிலிருந்து" : "From our fields"}
						<br />
						<i>{ta ? "உங்கள் வீடு வரை." : "to your door."}</i>
					</h1>
					<p>
						{ta
							? "அருகிலுள்ள பண்ணைகளிலிருந்து காய்கறிகள், பழங்கள் மற்றும் கீரைகள். உங்கள் பகுதிக்கு விநியோகம் உள்ளதா எனப் பார்க்கவும்."
							: `Fresh vegetables, fruit and greens from nearby farms. Check if we
						deliver to your neighbourhood.`}
					</p>
					<form
						onSubmit={async (e) => {
							e.preventDefault();
							const pin = new FormData(e.currentTarget).get("pin");
							wait(true);
							set("");
							try {
								const r = await apiFetch(`/areas/${pin}`, {
									signal: AbortSignal.timeout(5000),
								});
								if (!r.ok) throw Error();
								const data = await r.json();
								if (typeof data.available !== "boolean") throw Error();
								set(
									data.available
										? ta
											? "உங்கள் பகுதிக்கு விநியோகம் உண்டு."
											: `We deliver to ${pin}!`
										: ta
											? "தற்போது விநியோகம் இல்லை."
											: `Delivery isn’t available at ${pin} yet.`,
								);
							} catch {
								set("We couldn’t check delivery. Please try again shortly.");
							} finally {
								wait(false);
							}
						}}
					>
						<input
							name="pin"
							aria-label="Delivery PIN code"
							required
							disabled={busy}
							inputMode="numeric"
							pattern="[1-9][0-9]{5}"
							maxLength={6}
							placeholder={ta ? "அஞ்சல் குறியீடு" : "Enter PIN code"}
						/>
						<button disabled={busy} type="submit">
							{busy ? "…" : ta ? "சரிபார் →" : "Check delivery →"}
						</button>
					</form>
					<div role="status">{message}</div>
				</section>
				<Image
					src="/farmer.png"
					alt="A smiling Tamil farmer holding a basket of vegetables"
					width={1122}
					height={1402}
					priority
					sizes="(max-width:760px) 75vw, 40vw"
				/>
			</main>
			<HomeCatalog />
			<footer>Lunora Ventures Private Limited</footer>
		</>
	);
}
