import type { DatabaseSync } from "node:sqlite";
export function analytics(db: DatabaseSync) {
	return {
		demand: db
			.prepare(`WITH volume AS (
SELECT crop,unit,count(DISTINCT oid) samples,sum(qty) sold,sum(qty*rate) gross
FROM lines JOIN offers ON offers.id=batch JOIN delivered ON delivered.id=oid
WHERE delivered.created>=datetime('now','-28 days') GROUP BY crop,unit),
supply AS (SELECT crop,coalesce(unit,measure) unit,sum(available) remaining FROM stock JOIN offers USING(id)
LEFT JOIN catalogue USING(id) WHERE quality='Passed' AND expires>=date('now','+330 minutes') GROUP BY crop,coalesce(unit,measure))
SELECT crop,unit,samples,sold,coalesce(remaining,0) stock,
CASE WHEN samples>=4 THEN (sold+3)/4 ELSE 'Need four delivered orders' END weeklyUnits,
CASE WHEN samples>=4 THEN gross/4 END weeklyGross,
CASE WHEN samples>=4 THEN max(0,(sold+3)/4-coalesce(remaining,0)) END suggestedPurchase
FROM volume LEFT JOIN supply USING(crop,unit) ORDER BY sold DESC`)
			.all(),
		seasonality: db
			.prepare(
				"SELECT strftime('%Y-%m',delivered.created) month,crop,unit,sum(qty) sold FROM lines JOIN delivered ON delivered.id=oid JOIN offers ON offers.id=batch GROUP BY month,crop,unit ORDER BY month DESC",
			)
			.all(),
		segments: db
			.prepare(
				"SELECT segment,count(*) customers FROM (SELECT CASE WHEN count(orders.id)=0 THEN 'New' WHEN count(orders.id)=1 THEN 'First order' ELSE 'Repeat' END segment FROM users LEFT JOIN orders ON users.id=orders.uid AND orders.status='Delivered' WHERE role='customer' GROUP BY users.id) GROUP BY segment",
			)
			.all(),
		wasteRisk: db
			.prepare(
				"SELECT stock.id,crop,available,expires,price*available costAtRisk FROM stock JOIN offers USING(id) WHERE available>0 AND expires<=date('now','+330 minutes','+2 days') ORDER BY expires",
			)
			.all(),
		dispatchGroups: db
			.prepare(
				"SELECT pin,slot,count(*) stops FROM orders WHERE status='Packed' GROUP BY pin,slot ORDER BY stops DESC",
			)
			.all(),
	};
}
export function suggestions(db: DatabaseSync, uid: number) {
	return db
		.prepare(`SELECT s.id,crop,rate,expires FROM stock s JOIN offers USING(id)
WHERE available>0 AND quality='Passed' AND expires>=date('now','+330 minutes')
ORDER BY EXISTS(SELECT 1 FROM saved WHERE uid=? AND batch=s.id) DESC,
(SELECT sum(qty) FROM lines JOIN delivered ON delivered.id=oid WHERE batch=s.id) DESC,expires LIMIT 4`)
		.all(uid);
}
export function backtest(db: DatabaseSync) {
	const rows = db
		.prepare(
			`SELECT crop,unit,CAST((julianday('now')-julianday(delivered.created))/7 AS INTEGER) week,sum(qty) sold FROM delivered JOIN lines ON delivered.id=oid JOIN offers ON offers.id=batch WHERE delivered.created BETWEEN datetime('now','-84 days') AND datetime('now') GROUP BY crop,unit,week`,
		)
		.all();
	const groups = new Map<string, number[]>();
	for (const row of rows) {
		const k = JSON.stringify([row.crop, row.unit]);
		if (!groups.has(k)) groups.set(k, Array(12).fill(0));
		const weeks = groups.get(k);
		if (weeks && Number(row.week) < 12)
			weeks[Number(row.week)] = Number(row.sold);
	}
	return [...groups].map(([key, weeks]) => {
		const [crop, unit] = JSON.parse(key);
		const active = weeks.filter((x) => x > 0).length;
		if (active < 8)
			return { crop, unit, active, status: "Insufficient history" };
		const candidates = [1, 2, 4, 8].map((window) => {
			const estimate = (i: number) =>
				weeks.slice(i, i + window).reduce((a, b) => a + b, 0) / window;
			const errors = [1, 2, 3].map((i) => Math.abs(weeks[i] - estimate(i + 1)));
			return {
				window,
				trainingMAE: errors.reduce((a, b) => a + b, 0) / 3,
				holdoutError: Math.abs(weeks[0] - estimate(1)),
				next: Math.round(estimate(0)),
			};
		});
		const best = candidates.sort((a, b) => a.trainingMAE - b.trainingMAE)[0];
		return {
			crop,
			unit,
			active,
			...best,
			baselineError: Math.abs(weeks[0] - weeks[1]),
			status: "Estimate only · review before purchase",
		};
	});
}
