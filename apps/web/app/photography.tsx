"use client";
import Image from "next/image";
import { useLocale } from "./locale";
import photos from "./photos.json";
export function pathFor(crop: string) {
	const key = crop.toLowerCase();
	return Object.hasOwn(photos, key) ? `/products/${key}.jpg` : "";
}
export function Harvest() {
	const { ta } = useLocale();
	return (
		<section
			className="harvest"
			aria-label={ta ? "விளைபொருட்கள்" : "Explore the harvest"}
		>
			{[
				["mango", "Fruit trees", "பழ மரங்கள்"],
				["spinach", "Leafy plants", "கீரைகள்"],
				["microgreens", "Microgreens", "நுண்கீரைகள்"],
				["carrot", "Vegetables", "காய்கறிகள்"],
				["banana", "Fresh fruit", "பழங்கள்"],
			].map(([k, en, tamil]) => (
				<figure key={k}>
					<Image
						width={320}
						height={260}
						src={pathFor(k)}
						alt={ta ? tamil : en}
					/>
					<figcaption>{ta ? tamil : en}</figcaption>
				</figure>
			))}
		</section>
	);
}
export function Story() {
	const { ta } = useLocale();
	return (
		<>
			<section className="story">
				<Image
					width={768}
					height={512}
					src="/growers.png"
					alt={
						ta
							? "விவசாயியும் விநியோக ஊழியரும்"
							: "Illustrated grower and delivery partner"
					}
				/>
				<div>
					<h2>{ta ? "வயலில் இருந்து வீடு வரை" : "From seedling to doorstep"}</h2>
					<p>
						{ta
							? "விவசாயி அறுவடை விவரங்களைப் பகிர்கிறார். கிடங்கில் தரமும் அளவும் பதிவு செய்யப்படுகின்றன. ஆர்டரின் நிலையை கடையில் பார்க்கலாம்."
							: "Growers share their harvest. The warehouse records each batch’s quantity and grade. Follow your order in the shop as it’s packed and sent out."}
					</p>
				</div>
			</section>
			<details>
				<summary>{ta ? "படங்களின் விவரங்கள்" : "Photography credits"}</summary>
				<p>
					{ta
						? "படங்கள் விளக்கத்திற்காக மட்டுமே."
						: "Illustrative photographs from Wikimedia Commons. The original files are credited below. Display sizes and cropping vary."}
				</p>
				{Object.entries(photos).map(([key, [file, author, license]]) => (
					<p key={key}>
						<a
							href={
								"https://commons.wikimedia.org/wiki/File:" +
								encodeURIComponent(file.replaceAll(" ", "_"))
							}
						>
							{file}
						</a>{" "}
						· {author} ·{" "}
						<a
							href={
								license
									? "https://creativecommons.org/publicdomain/zero/1.0/"
									: "https://creativecommons.org/licenses/by-sa/4.0/"
							}
						>
							{license || "CC BY-SA 4.0"}
						</a>
					</p>
				))}
			</details>
		</>
	);
}
