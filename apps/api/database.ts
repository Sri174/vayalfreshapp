export const opsSchema = `
CREATE TABLE farms(uid INTEGER PRIMARY KEY REFERENCES users(id),name TEXT,address TEXT,village TEXT,district TEXT,state TEXT,location TEXT,details TEXT,document TEXT,harvest TEXT,verified INTEGER DEFAULT 0);
CREATE TABLE purchases(id INTEGER PRIMARY KEY,offer INTEGER UNIQUE REFERENCES offers(id),staff INTEGER REFERENCES users(id),qty INTEGER,price INTEGER,due TEXT,status TEXT DEFAULT 'Requested',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE history(id INTEGER PRIMARY KEY,actor INTEGER REFERENCES users(id),action TEXT,details TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER guard_update BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'Immutable'); END;
CREATE TRIGGER guard_delete BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT,'Immutable'); END;
`;

import { shopSchema } from "./shop";
export const marketSchema = `
CREATE TABLE stock(id INTEGER PRIMARY KEY REFERENCES offers(id),available INTEGER CHECK(available>=0),received INTEGER,rate INTEGER,expires TEXT,grade TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users(id),address TEXT,pin TEXT,total INTEGER DEFAULT 0,status TEXT DEFAULT 'Received',created TEXT DEFAULT CURRENT_TIMESTAMP,ref TEXT,UNIQUE(uid,ref));
CREATE TABLE lines(oid INTEGER REFERENCES orders(id),batch INTEGER REFERENCES stock(id),qty INTEGER,rate INTEGER,PRIMARY KEY(oid,batch));
CREATE TABLE events(id INTEGER PRIMARY KEY,oid INTEGER REFERENCES orders(id),status TEXT,actor INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE settings(id INTEGER PRIMARY KEY,paused INTEGER DEFAULT 0,notice TEXT DEFAULT '');
INSERT INTO settings(id) VALUES(1);`;
export const schema = `
CREATE TABLE users(id INTEGER PRIMARY KEY,phone TEXT UNIQUE NOT NULL,role TEXT NOT NULL,salt TEXT NOT NULL,digest TEXT NOT NULL,active INTEGER DEFAULT 1);
CREATE TABLE sessions(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE audit(id INTEGER PRIMARY KEY,subject TEXT,event TEXT,at INTEGER);
CREATE INDEX login_idx ON audit(subject,at);
ALTER TABLE offers ADD COLUMN owner INTEGER REFERENCES users(id);`;

import { constants, copyFileSync, existsSync } from "node:fs";
import { backup, DatabaseSync } from "node:sqlite";
import "dotenv/config";

const migrations = [
	`CREATE TABLE IF NOT EXISTS areas(pin TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY, crop TEXT NOT NULL, kg INTEGER NOT NULL, price INTEGER NOT NULL,status TEXT DEFAULT 'Pending', created TEXT DEFAULT CURRENT_TIMESTAMP);`,
	schema,
	marketSchema,
	`CREATE TABLE otp(phone TEXT PRIMARY KEY,purpose TEXT,digest BLOB,expires INTEGER,attempts INTEGER);
CREATE TABLE sends(phone TEXT,ip TEXT,at INTEGER);
ALTER TABLE sessions ADD COLUMN device TEXT DEFAULT 'Unknown';
ALTER TABLE sessions ADD COLUMN sid TEXT;
DELETE FROM sessions;
ALTER TABLE sessions ADD COLUMN refresh TEXT;CREATE UNIQUE INDEX session_refresh ON sessions(refresh);CREATE TABLE assignments(oid INTEGER PRIMARY KEY REFERENCES orders(id),uid INTEGER REFERENCES users(id));`,
	shopSchema,
	opsSchema,
	`CREATE TABLE warehouses(id INTEGER PRIMARY KEY,name TEXT UNIQUE);
INSERT INTO warehouses VALUES(1,'Main');
ALTER TABLE stock ADD COLUMN warehouse INTEGER NOT NULL DEFAULT 1;
ALTER TABLE stock ADD COLUMN quality TEXT DEFAULT 'Passed';
CREATE TABLE movements(id INTEGER PRIMARY KEY,batch INTEGER REFERENCES stock(id),actor INTEGER,reason TEXT,delta INTEGER,balance INTEGER,warehouse INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);
INSERT INTO movements(batch,reason,delta,balance,warehouse) SELECT id,'Opening',available,available,warehouse FROM stock;
CREATE TABLE context(actor INTEGER,reason TEXT);
INSERT INTO context VALUES(NULL,'Receipt');
CREATE TRIGGER intake AFTER INSERT ON stock BEGIN INSERT INTO movements(batch,actor,reason,delta,balance,warehouse) SELECT NEW.id,actor,reason,NEW.available,NEW.available,NEW.warehouse FROM context; END;
CREATE TRIGGER movement AFTER UPDATE ON stock BEGIN INSERT INTO movements(batch,actor,reason,delta,balance,warehouse) SELECT NEW.id,actor,reason,NEW.available-OLD.available,NEW.available,NEW.warehouse FROM context; END;
CREATE TRIGGER movement_delete BEFORE DELETE ON movements BEGIN SELECT RAISE(ABORT,'Immutable'); END;
CREATE TRIGGER movement_update BEFORE UPDATE ON movements BEGIN SELECT RAISE(ABORT,'Immutable'); END;`,
	`CREATE TABLE drivers(uid INTEGER PRIMARY KEY REFERENCES users(id),name TEXT,pin TEXT,available INTEGER,verified INTEGER DEFAULT 0);
ALTER TABLE assignments ADD COLUMN route TEXT;
CREATE TABLE attempts(id INTEGER PRIMARY KEY,oid INTEGER REFERENCES orders(id),driver INTEGER REFERENCES users(id),result TEXT,proof TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE cases(id INTEGER PRIMARY KEY,oid INTEGER REFERENCES orders(id),kind TEXT,reason TEXT,resolution TEXT);`,
	`CREATE TABLE suppliers(id INTEGER PRIMARY KEY,name TEXT UNIQUE,contact TEXT);
CREATE TABLE reviews(uid INTEGER REFERENCES users(id),batch INTEGER REFERENCES stock(id),stars INTEGER,comment TEXT,PRIMARY KEY(uid,batch));
CREATE TABLE flags(name TEXT PRIMARY KEY,enabled INTEGER);`,
	`CREATE TABLE releases(platform TEXT,latest TEXT,minimum TEXT,build INTEGER,notes TEXT,kind TEXT,publish TEXT,enabled INTEGER,PRIMARY KEY(platform,build));`,
	`CREATE TABLE preferences(uid INTEGER PRIMARY KEY REFERENCES users(id),marketing INTEGER DEFAULT 0);
CREATE TABLE inbox(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users(id),message TEXT,seen INTEGER DEFAULT 0,created TEXT DEFAULT CURRENT_TIMESTAMP,reference TEXT,UNIQUE(uid,reference));
CREATE TRIGGER welcome AFTER INSERT ON users BEGIN INSERT INTO inbox(uid,message) VALUES(NEW.id,'Account created');END;
CREATE TRIGGER order_notice AFTER INSERT ON events BEGIN INSERT INTO inbox(uid,message,reference) SELECT uid,'Order #'||NEW.oid||' · '||NEW.status,'order-'||NEW.id FROM orders WHERE id=NEW.oid;END;
CREATE TRIGGER offer_notice AFTER UPDATE OF status ON offers WHEN NEW.owner IS NOT NULL BEGIN INSERT INTO inbox(uid,message) VALUES(NEW.owner,NEW.crop||' · '||NEW.status);END;
CREATE TRIGGER purchase_notice AFTER INSERT ON purchases BEGIN INSERT INTO inbox(uid,message) SELECT owner,'New purchase request for '||crop FROM offers WHERE id=NEW.offer;END;
CREATE TRIGGER route_notice AFTER INSERT ON assignments BEGIN INSERT INTO inbox(uid,message) VALUES(NEW.uid,'Assigned order #'||NEW.oid);END;
CREATE TRIGGER low_notice AFTER UPDATE OF available ON stock WHEN OLD.available>5 AND NEW.available<=5 BEGIN INSERT INTO inbox(uid,message) SELECT id,'Low stock · batch #'||NEW.id FROM users WHERE active AND role IN ('warehouse','admin','superadmin');END;`,
	`CREATE TABLE delivery_costs(oid INTEGER PRIMARY KEY REFERENCES orders(id),cost INTEGER,staff INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE VIEW delivered AS SELECT orders.id,orders.created,orders.total,orders.fee,orders.discount,orders.tax,coalesce(delivery_costs.cost,0) deliveryCost, (SELECT sum(qty*price) FROM lines JOIN offers ON batch=offers.id WHERE oid=orders.id) produceCost FROM orders LEFT JOIN delivery_costs ON delivery_costs.oid=orders.id WHERE orders.status='Delivered';`,
	`CREATE INDEX orders_owner ON orders(uid,id);CREATE INDEX line_batch ON lines(batch);CREATE INDEX events_order ON events(oid,id);CREATE INDEX inbox_owner ON inbox(uid,id);CREATE INDEX movements_batch ON movements(batch,id);CREATE INDEX offers_owner ON offers(owner,id);CREATE INDEX sessions_owner ON sessions(uid);CREATE INDEX stock_expiry ON stock(expires,available);`,
	`CREATE TABLE coupons(code TEXT PRIMARY KEY,percent INTEGER,expires TEXT,enabled INTEGER);ALTER TABLE orders ADD COLUMN coupon TEXT;`,
	`ALTER TABLE offers ADD COLUMN measure TEXT DEFAULT 'kg';
UPDATE offers SET measure=(SELECT unit FROM catalogue WHERE catalogue.id=offers.id) WHERE id IN(SELECT id FROM catalogue);
ALTER TABLE settings ADD COLUMN allocation TEXT DEFAULT 'FEFO';
CREATE VIEW sale_lots AS SELECT stock.*,crop,coalesce(unit,measure) unit,origin,coalesce(discount,0) discount,coalesce(tax,0) tax FROM stock JOIN offers USING(id) LEFT JOIN catalogue USING(id) WHERE quality='Passed' AND available>0;`,
	`CREATE TABLE carts(uid INTEGER REFERENCES users(id),batch INTEGER REFERENCES stock(id),qty INTEGER NOT NULL CHECK(qty>0),PRIMARY KEY(uid,batch));
CREATE TABLE line_prices(oid INTEGER,batch INTEGER,discount INTEGER,tax INTEGER,PRIMARY KEY(oid,batch),FOREIGN KEY(oid,batch) REFERENCES lines(oid,batch));
CREATE TABLE reductions(id INTEGER PRIMARY KEY,oid INTEGER REFERENCES orders(id),batch INTEGER REFERENCES stock(id),previous INTEGER,fulfilled INTEGER,reason TEXT,actor INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);`,
	`CREATE TABLE invites(digest TEXT PRIMARY KEY,phone TEXT,role TEXT,expires INTEGER,used INTEGER);
CREATE UNIQUE INDEX live_invite ON invites(phone,role) WHERE used IS NULL;`,
	`CREATE TABLE vault(id TEXT PRIMARY KEY,owner INTEGER REFERENCES users(id),kind TEXT,oid INTEGER REFERENCES orders(id),payload BLOB NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX vault_owner ON vault(owner,kind);`,
	`CREATE TABLE splits(child INTEGER PRIMARY KEY REFERENCES stock(id),parent INTEGER REFERENCES stock(id),qty INTEGER NOT NULL,actor INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE VIEW reconciliation AS SELECT stock.id batch,warehouse,available,SUM(delta) ledger,available-SUM(delta) variance FROM stock JOIN (SELECT batch,delta FROM movements) ON batch=stock.id GROUP BY stock.id;`,
	`ALTER TABLE areas ADD COLUMN polygon TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN location TEXT DEFAULT '';
CREATE TABLE returns(id INTEGER PRIMARY KEY,caseId INTEGER REFERENCES cases(id),batch INTEGER REFERENCES stock(id),qty INTEGER,actor INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);`,
	`CREATE TABLE supplier_orders(id INTEGER PRIMARY KEY,supplier INTEGER REFERENCES suppliers(id),product TEXT,qty INTEGER,rate INTEGER,status TEXT DEFAULT 'Requested',actor INTEGER REFERENCES users(id),created TEXT DEFAULT CURRENT_TIMESTAMP);`,
	`CREATE TABLE adoption(platform TEXT,version TEXT,day TEXT,launches INTEGER,PRIMARY KEY(platform,version,day));`,
	`CREATE TABLE contacts(uid INTEGER REFERENCES users(id),channel TEXT,target TEXT,PRIMARY KEY(uid,channel));
CREATE TABLE templates(channel TEXT PRIMARY KEY,body TEXT NOT NULL);
INSERT INTO templates VALUES('email','A new update is available in your Vayal Fresh inbox.'),('push','A new Vayal Fresh update is available.');
CREATE TABLE outbox(id INTEGER PRIMARY KEY,mid INTEGER REFERENCES inbox(id),channel TEXT,attempts INTEGER DEFAULT 0,due INTEGER DEFAULT 0,state TEXT DEFAULT 'queued',UNIQUE(mid,channel));
CREATE INDEX queue_due ON outbox(state,due);
CREATE TRIGGER enqueue AFTER INSERT ON inbox BEGIN INSERT OR IGNORE INTO outbox(mid,channel) SELECT NEW.id,channel FROM contacts WHERE uid=NEW.uid;END;
CREATE TABLE deliveries(id INTEGER PRIMARY KEY,job INTEGER REFERENCES outbox(id),status TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);`,
	`CREATE TABLE invoices(oid INTEGER PRIMARY KEY REFERENCES orders(id),issued TEXT DEFAULT CURRENT_TIMESTAMP,snapshot TEXT NOT NULL);
CREATE TRIGGER invoice_guard_update BEFORE UPDATE ON invoices BEGIN SELECT RAISE(ABORT,'Immutable invoice');END;
CREATE TRIGGER invoice_guard_delete BEFORE DELETE ON invoices BEGIN SELECT RAISE(ABORT,'Immutable invoice');END;
CREATE VIEW invoice_source AS SELECT id oid,json_object('number','VF-'||id,'total',total,'discount',discount,'tax',tax,'fee',fee,'items',(SELECT json_group_array(json_object('item',crop,'unit',unit,'quantity',qty,'price',rate,'gross',qty*rate)) FROM lines JOIN offers ON offers.id=batch WHERE oid=o.id AND qty>0)) snapshot FROM orders o WHERE status='Delivered';
INSERT INTO invoices(oid,snapshot) SELECT * FROM invoice_source;
CREATE TRIGGER delivered_invoice AFTER UPDATE OF status ON orders WHEN NEW.status='Delivered' AND OLD.status<>'Delivered' BEGIN INSERT INTO invoices(oid,snapshot) SELECT * FROM invoice_source WHERE oid=NEW.id;END;
CREATE TRIGGER delivery_cost_lock BEFORE UPDATE ON delivery_costs BEGIN SELECT RAISE(ABORT,'Immutable cost');END;
CREATE TRIGGER delivery_cost_delete BEFORE DELETE ON delivery_costs BEGIN SELECT RAISE(ABORT,'Immutable cost');END;`,
];
export function atomic<T>(db: DatabaseSync, work: () => T) {
	db.exec("BEGIN IMMEDIATE");
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (e) {
		db.exec("ROLLBACK");
		throw e;
	}
}
export function version(db: DatabaseSync) {
	return Number(db.prepare("PRAGMA user_version").get()?.user_version);
}
export function open(path = process.env.VAYAL_DB || "vayal.sqlite") {
	const db = new DatabaseSync(path);
	try {
		db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
		atomic(db, () => {
			const v = version(db);
			if (v < 0 || v > migrations.length) throw Error("Unsupported schema");
			for (let i = v; i < migrations.length; i++)
				db.exec(`${migrations[i]};PRAGMA user_version=${i + 1}`);
			db.prepare("SELECT pin,enabled FROM areas LIMIT 0");
			db.prepare("SELECT id,crop,kg,price,status,created FROM offers LIMIT 0");
		});
		return db;
	} catch (e) {
		db.close();
		throw e;
	}
}
export function verify(path: string) {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		if (
			db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
			db.prepare("PRAGMA foreign_key_check").get() ||
			version(db) > migrations.length ||
			version(db) < 1
		)
			throw Error("Invalid backup");
		db.prepare("SELECT pin FROM areas");
		db.prepare("SELECT id FROM offers");
	} finally {
		db.close();
	}
}
export async function snapshot(db: DatabaseSync, file: string) {
	if (existsSync(file)) throw Error("Choose a new backup filename");
	await backup(db, file);
	verify(file);
}
export function restore(source: string, target: string) {
	verify(source);
	copyFileSync(source, target, constants.COPYFILE_EXCL);
	verify(target);
}
if (require.main === module) {
	const [command, file, target] = process.argv.slice(2);
	if (command === "restore" && file && target) restore(file, target);
	else if (
		command === "backup" &&
		existsSync(process.env.VAYAL_DB || "vayal.sqlite")
	) {
		const db = open();
		const name = file || `backup-${Date.now()}.sqlite`;
		snapshot(db, name)
			.then(() => console.log("Verified", name))
			.finally(() => db.close());
	} else throw Error("Check database path and command arguments");
}
