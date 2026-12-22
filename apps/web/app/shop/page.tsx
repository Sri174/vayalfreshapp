"use client";
import Link from "next/link";
import { useState } from "react";
import { Access, account, Security } from "../access";
import { useLocale } from "../locale";
import Market from "../market";
import Ops from "../ops";
export default function Shop() {
	const { t } = useLocale();
	const [signed, set] = useState(false);
	return (
		<section className="desk">
			<Link href="/">{t("← Vayal Fresh")}</Link>
			<h1>{t("Farm shop")}</h1>
			{signed ? (
				<>
					<button
						type="button"
						onClick={async () => {
							if ((await account({ action: "logout" })).ok) set(false);
						}}
					>
						{" "}
						{t("Sign out")}{" "}
					</button>
					<Security />
					<Market admin={false} />
					<Ops rights={["shop"]} />
				</>
			) : (
				<Access kind="customer" done={() => set(true)} />
			)}
		</section>
	);
}
