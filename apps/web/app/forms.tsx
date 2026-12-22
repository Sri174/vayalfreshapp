import { useId } from "react";
import { useLocale } from "./locale";
export type Send = (d: object) => Promise<boolean>;
export function Action({
	send,
	action,
	values,
	fields,
	label,
}: {
	send: Send;
	action: string;
	values?: object;
	fields: Record<string, string | number | string[]>;
	label: string;
}) {
	const { t } = useLocale();
	const prefix = useId();
	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				const el = e.currentTarget;
				const f = new FormData(el);
				const d: Record<string, unknown> = { action, ...values };
				for (const [k, v] of Object.entries(fields))
					d[k] = typeof v === "number" ? Number(f.get(k)) : f.get(k);
				if (await send(d)) el.reset();
			}}
		>
			{Object.entries(fields).map(([k, v]) => (
				<label key={k} htmlFor={prefix + k}>
					{t(k)}{" "}
					{Array.isArray(v) ? (
						<select required name={k} id={prefix + k}>
							{v.map((x) => (
								<option value={x} key={x}>
									{t(x)}
								</option>
							))}
						</select>
					) : (
						<input
							required={typeof v === "number" || v !== "?"}
							name={k}
							id={prefix + k}
							type={
								typeof v === "number"
									? "number"
									: v === "date"
										? "date"
										: "text"
							}
							defaultValue={v === "?" || v === "date" ? "" : v}
						/>
					)}
				</label>
			))}
			<button type="submit">{label}</button>
		</form>
	);
}
