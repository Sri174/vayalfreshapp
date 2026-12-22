import { Ip, Query, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { account, session } from "./accounts";
import { savePolygon, validateLocation } from "./geo";
import { help } from "./help";
import { challenge } from "./identity";
import { invoice } from "./invoices";
import { market } from "./market";
import { notifications } from "./notify";
import { ops } from "./ops";
import { enforce, launch } from "./releases";
import { audited, report } from "./reports";
import { monitor, validateRuntime } from "./runtime";
import { security } from "./security";
import { catalog } from "./shop";
import { bank, documents, upload } from "./vault";
import { work } from "./work";
import "reflect-metadata";
import "dotenv/config";
import {
	BadRequestException,
	Body,
	ConsoleLogger,
	Controller,
	ForbiddenException,
	Get,
	Header,
	Headers,
	HttpException,
	Module,
	Param,
	Post,
	ServiceUnavailableException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { config } from "dotenv";
import { Store } from "./store";

if (process.env.NODE_ENV !== "production")
	config({ path: ".portal.env", quiet: true });
@Controller()
class Routes {
	constructor(private store: Store) {}
	@Post("help") help(
		@Headers("cookie") c: string,
		@Headers("x-vayal") flag: string,
		@Body() d: unknown,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return help(this.store.db, c, d);
	}
	@Get("invoice/:id") invoice(
		@Param("id") id: string,
		@Headers("cookie") cookie: string,
	) {
		return invoice(this.store.db, cookie, Number(id));
	}
	@Get("notifications") notifications(@Headers("cookie") c: string) {
		return notifications(this.store.db, c);
	}
	@Post("notifications") notify(
		@Headers("cookie") c: string,
		@Headers("x-vayal") flag: string,
		@Body() body: unknown,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return notifications(this.store.db, c, body);
	}
	@Get("reports") report(
		@Headers("cookie") c: string,
		@Query() query: unknown,
	) {
		return report(this.store.db, c, query);
	}

	@Post("polygon") polygon(
		@Headers("cookie") c: string,
		@Body() body: unknown,
		@Headers("x-vayal") flag: string,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return savePolygon(this.store.db, c, body);
	}
	@Get("documents") files(@Headers("cookie") c: string) {
		return documents(this.store.db, c);
	}
	@Get("documents/:id") read(
		@Headers("cookie") c: string,
		@Param("id") id: string,
	) {
		return documents(this.store.db, c, id);
	}
	@Post("bank") bank(
		@Headers("cookie") c: string,
		@Headers("x-vayal") flag: string,
		@Body() body: unknown,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return bank(this.store.db, c, body);
	}
	@Post("documents/:id")
	@UseInterceptors(
		FileInterceptor("file", {
			limits: { fileSize: 4000000, files: 1, fields: 1 },
		}),
	)
	upload(
		@Headers("cookie") c: string,
		@Headers("x-vayal") flag: string,
		@Param("id") kind: string,
		@UploadedFile() file: { buffer: Buffer },
		@Body("order") order: string,
	) {
		if (flag !== "1") throw new ForbiddenException();
		if (!file) throw new BadRequestException();
		return upload(this.store.db, c, kind, order, file.buffer);
	}
	@Post("market-api") @Header("Cache-Control", "no-store") async market(
		@Headers("cookie") c: string,
		@Body() b: unknown,
		@Headers("x-vayal") flag: string,
	) {
		if (flag !== "1") throw new ForbiddenException();
		await validateLocation(this.store.db, b);
		return market(this.store.db, c, b);
	}
	@Get("market-api") @Header("Cache-Control", "no-store") view(
		@Headers("cookie") c: string,
	) {
		return market(this.store.db, c);
	}
	@Get("releases/:app/:version") @Header("Cache-Control", "no-store") release(
		@Param("app") app: string,
		@Param("version") version: string,
	) {
		return launch(this.store.db, app, version);
	}
	@Get("catalog") catalog() {
		return catalog(
			this.store.db,
			new Date(Date.now() + 19800000).toISOString().slice(0, 10),
		);
	}
	@Get("health/live") live() {
		return { ok: true };
	}
	@Get("health/ready") async ready() {
		try {
			this.store.db.prepare("SELECT count(*) FROM areas").get();
			return this.live();
		} catch {
			throw new ServiceUnavailableException();
		}
	}
	@Post("challenge") async challenge(
		@Body() body: unknown,
		@Ip() ip: string,
		@Headers("x-vayal") flag: string,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return challenge(this.store.db, body, ip);
	}
	@Get("operations") @Header("Cache-Control", "no-store") ops(
		@Headers("cookie") c: string,
	) {
		return ops(this.store.db, c);
	}
	@Post("operations") updateOps(
		@Headers("cookie") c: string,
		@Headers("x-vayal") flag: string,
		@Body() body: unknown,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return ops(this.store.db, c, body);
	}
	@Get("work") @Header("Cache-Control", "no-store") work(
		@Headers("cookie") c: string,
	) {
		return work(this.store.db, c);
	}
	@Get("security") @Header("Cache-Control", "no-store") info(
		@Headers("cookie") c: string,
	) {
		return security(this.store.db, c);
	}
	@Post("security") change(
		@Headers("cookie") c: string,
		@Body() b: unknown,
		@Headers("x-vayal") flag: string,
	) {
		if (flag !== "1") throw new ForbiddenException();
		return security(this.store.db, c, b);
	}
	@Post("account")
	@Header("Cache-Control", "no-store")
	async account(
		@Headers("cookie") cookie: string,
		@Headers("x-vayal") flag: string,
		@Body() body: unknown,
		@Headers("user-agent") device: string,
		@Res({ passthrough: true }) response: {
			setHeader: (name: string, value: string[]) => void;
		},
	) {
		if (flag !== "1") throw new ForbiddenException();
		const { role, token, refresh } = await account(
			this.store.db,
			body,
			cookie,
			device,
		);
		const flags = `; HttpOnly; SameSite=Strict${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
		response.setHeader("Set-Cookie", [
			`vf=${token}; Path=/; Max-Age=${token ? 900 : 0}${flags}`,
			`vfr=${refresh}; Path=/account; Max-Age=${refresh ? 28800 : 0}${flags}`,
		]);
		return { role };
	}
	@Get("portal/:role")
	@Header("Cache-Control", "no-store")
	list(@Param("role") role: string, @Headers("cookie") auth: string) {
		if (
			this.store.role(auth).toLowerCase() !== role ||
			!["farmer", "admin"].includes(role)
		)
			throw new ForbiddenException();
		return this.store.list(auth);
	}
	@Post("portal/:role")
	update(
		@Param("role") role: string,
		@Headers("cookie") auth: string,
		@Headers("x-vayal") flag: string,
		@Body() body: unknown,
	) {
		if (flag !== "1") throw new ForbiddenException();
		if (
			this.store.role(auth).toLowerCase() !== role ||
			!["farmer", "admin"].includes(role)
		)
			throw new ForbiddenException();
		return audited(this.store.db, auth, body, () =>
			this.store.update(auth, body),
		);
	}
	@Get("areas/:pin") area(@Param("pin") pin: string) {
		if (!/^[1-9][0-9]{5}$/.test(pin)) throw new BadRequestException();
		return {
			available: !!this.store.db
				.prepare("SELECT enabled FROM areas WHERE pin=?")
				.get(pin)?.enabled,
		};
	}
}
@Module({ controllers: [Routes], providers: [Store] })
class Api {}
export async function create() {
	validateRuntime(process.env);
	const logger = new ConsoleLogger({ json: true });
	const app = await NestFactory.create(Api, { logger });
	app.enableShutdownHooks();
	app.use(monitor());
	const store = app.get(Store);
	app.useGlobalGuards({
		canActivate(ctx) {
			const req = ctx.switchToHttp().getRequest();
			if (
				/^\/(help|invoice|notifications|operations|portal|reports|work|market-api|bank|documents|polygon)(\/|$)/.test(
					req.path,
				)
			) {
				const u = session(store.db, req.headers.cookie);
				enforce(store.db, u.role, req.headers["x-vayal-version"] ?? "");
			}
			return true;
		},
	});
	app.useGlobalFilters({
		catch(error, host) {
			const status = error instanceof HttpException ? error.getStatus() : 500;
			if (status >= 500) logger.error({ status, event: "request_failed" });
			host.switchToHttp().getResponse().status(status).json({ status });
		},
	});
	if (process.env.NODE_ENV !== "production")
		SwaggerModule.setup(
			"docs",
			app,
			SwaggerModule.createDocument(
				app,
				new DocumentBuilder().setTitle("Vayal Fresh").setVersion("1").build(),
			),
		);
	return app;
}
if (require.main === module)
	void create().then((app) => app.listen(3001, "127.0.0.1"));
