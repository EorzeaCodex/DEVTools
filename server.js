"use strict";

const http = require("node:http");
const {createBackups, replaceFile} = require("./src/backups");
const {liveReload, openBrowser} = require("./src/live-reload");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {validateCombo} = require("./public/ComboEditor/validation.js");

const {searchHandler} = require("./src/global-search");
const {handleOrder} = require("./src/skill-order");
const {guideHandler} = require("./src/se-guide");
const {handleJobs, catalog, read} = require("./src/jobs");
const {listArticles, loadArticle} = require("./src/gold-saucer");
const GSArticle = require("./public/GSEditor/article");
const SkillData = require("./public/SkillEditor/model");

const types = {
	".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
	".svg": "image/svg+xml", ".ico": "image/x-icon", ".gif": "image/gif", ".avif": "image/avif",
	".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
};

function version(bytes) {
	return '"' + crypto.createHash("sha256").update(bytes).digest("hex") + '"';
}

function fail(status, message) {
	throw Object.assign(new Error(message), {status});
}

// Только существующие файлы в явно разрешённых каталогах, без переходов через ссылки.
function resolveFile(root, parts) {
	let file = root;
	for (const part of parts) {
		if (!part || part.startsWith(".") || /[\\:\x00-\x1f]|[. ]$/.test(part)) fail(404, "Недопустимый путь");
		file = path.join(file, part);
		if (fs.lstatSync(file).isSymbolicLink()) fail(404, "Ссылки отключены");
	}
	if (!fs.statSync(file).isFile()) fail(404, "Файл не найден");
	return file;
}

async function saveDatabase(req, file, backups, url, kind, website) {
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > 512 * 1024) fail(413, "Слишком большой файл");
		chunks.push(chunk);
	}
	let json = Buffer.concat(chunks).toString("utf8");
	const current = fs.readFileSync(file);
	if (req.headers["if-match"] !== version(current)) {
		fail(412, "Файл изменился на диске. Скачайте черновик и сравните обе версии.");
	}
	const text = current.toString("utf8");
	const source = text.replace(/^\uFEFF/, "");
	try {
		const data = JSON.parse(json);
		if (kind === "gold") {
			if (typeof data?.body !== "string") fail(422, "Ожидается содержимое статьи");
			json = GSArticle.replace(text, data.body);
		} else {
			const original = JSON.parse(source);
			if (kind === "skills") {
				SkillData.validate(data, original, path.basename(file));
				SkillData.checkNumbers(data);
				const rows = Object.fromEntries(Object.keys(original).map(key => [key, data[key]]));
				json = SkillData.serialize(rows, text);
			} else {
				// После перестановки умений тот же ключ может указывать на другой шаг.
				const job = catalog(website).jobs.find(job => job.combo && url === "/DB/Combo/" + job.slug + ".json");
				if (!job) fail(422, "Комбо не подключено к профессии.");
				const skills = read(website, job.skills);
				if (req.headers["x-skills-version"] !== version(skills)) {
					fail(412, "База умений изменилась. Скачайте черновик и обновите редактор.");
				}
				const db = JSON.parse(skills.replace(/^\uFEFF/, ""));
				validateCombo(data, original, new Set(Object.keys(db).filter(key => SkillData.isSkill(db[key]))));
				if (text.startsWith("\uFEFF")) json = "\uFEFF" + json;
			}
		}
	} catch (error) {
		fail(error.status || 422, error instanceof SyntaxError ? "Некорректный JSON" : error.message);
	}
	// Синхронный участок исключает чередование двух сохранений внутри процесса.
	if (!current.equals(Buffer.from(json))) {
		const backup = backups.snapshot([url.slice(1)], kind);
		if ('"' + backup.files[0].hash + '"' !== version(current) || !fs.readFileSync(file).equals(current)) {
			fail(412, "Файл изменился на диске. Обновите редактор.");
		}
		replaceFile(file, json);
	}
	return version(json);
}

// Адреса в браузере отделены от путей на диске и путей Live Reload.
const toolPages = new Map([
	["/", "/DEVTools/DEVPage.html"],
	["/GSEditor/builder", "/DEVTools/GSEditor/builder.html"],
]);
for (const name of ["JobManager", "SkillEditor", "ComboEditor", "SkillViewer", "GlobalSearch", "GSEditor", "Backups"]) {
	toolPages.set("/" + name, "/DEVTools/" + name + "/index.html");
}

const aliases = new Map([["/DEVTools", "/"], ["/DEVTools/", "/"], ["/DEVPage", "/"], ["/DEVPage.html", "/"]]);
for (const [route, file] of toolPages) {
	aliases.set(file, route);
	aliases.set(file.slice(0, -5), route);
	if (route !== "/") aliases.set(route + "/", route);
	if (file.endsWith("/index.html")) {
		for (const suffix of ["", "/", "/index", "/index.html"]) aliases.set("/DEVTools" + route + suffix, route);
		aliases.set(route + "/index.html", route);
	}
}

const previewFile = /^\/Redesign\/(?:[\w-]+\.html|css\/[\w.-]+\.css|js\/[\w.-]+\.js|Screenshots\/[\w.-]+\.png)$/;

function pageRoute(url) {
	if (aliases.has(url)) return {redirect: aliases.get(url)};
	if (toolPages.has(url)) return {file: toolPages.get(url)};
	const page = url.match(/^(\/(?:(?:Page|GoldSaucer|Redesign)\/)?[\w-]+)(\.html|\/)?$/);
	if (!page) return {file: url};
	return page[2] ? {redirect: page[1]} : {file: url + ".html"};
}

function localPage(html, file, live) {
	if (file.startsWith("/DEVTools/")) {
		// Редакторы используют относительные пути к своим стилям и скриптам.
		const base = path.posix.dirname(file) + "/";
		return html.replace("<head>", '<head>\n\t\t<base href="' + base + '">');
	}
	const dock = `<script defer src="/DEVTools/Shared/debug.js" data-live="${live}"></script>`;
	return html.replace(/<\/body>/i, dock + "</body>").replace(/(<a\b[^>]*?\shref=["'])\/(["'])/gi, "$1/index$2")
		.replace(/(<a\b[^>]*?\shref=["'])(\/?(?:(?:Page|GoldSaucer|Redesign)\/)?[\w-]+)\.html(?=[?#"'])/gi, "$1$2");
}

function findCdn(website, setting = "auto") {
	if (!setting) return null;
	if (setting !== "auto") return fs.realpathSync(path.resolve(__dirname, setting));

	// Проверяем только известные имена рядом с сайтом, без обхода других репозиториев.
	for (const name of ["JobUpdates", "FFXIVJobUpdatesRU"]) {
		const root = path.join(path.dirname(website), name);
		try {
			const data = path.join(root, "data");
			const directories = [root, data, path.join(data, "icons")];
			if (!directories.every(dir => fs.lstatSync(dir, {throwIfNoEntry: false})?.isDirectory())) continue;
			if (["GlobalSearch.json", "UpdateFlags.json"].every(file =>
				fs.lstatSync(path.join(data, file), {throwIfNoEntry: false})?.isFile())) return root;
		} catch (error) {
			console.warn("CDN ·", name, error.message);
		}
	}
	return null;
}

function createServer(options, backupBase = __dirname) {
	const website = fs.realpathSync(path.resolve(__dirname, options.website));
	const tools = path.join(__dirname, "public");
	const backups = createBackups(website, backupBase);
	const guide = guideHandler(website, backupBase);
	const cdn = findCdn(website, options.cdn);
	const searchCopies = cdn && createBackups(cdn, backupBase, true);
	const search = searchHandler(website, cdn, searchCopies);
	resolveFile(website, ["Assets", "js", "config.js"]);
	resolveFile(tools, ["DEVPage.html"]);
	const server = http.createServer(async (req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader("X-Frame-Options", "DENY");
		res.setHeader("Referrer-Policy", "same-origin");
		try {
			const port = req.socket.localPort;
			const host = req.headers.host;
			if (!["127.0.0.1:" + port, "localhost:" + port].includes(host)) fail(403, "Недопустимый хост");
			let url;
			try {
				url = decodeURIComponent(req.url.split("?")[0]);
			} catch {
				fail(400, "Недопустимый адрес");
			}
			// Закрываем и чтение служебных данных со сторонних страниц. Запись проверяется ещё и в обработчиках.
			if (url.startsWith("/__dev/") || req.method === "PUT") {
				const {origin, "sec-fetch-site": site} = req.headers;
				if ((origin !== undefined && origin !== "http://" + host) ||
					(site !== undefined && site !== "same-origin" && site !== "none")) fail(403, "Недопустимый источник");
			}
			if (reload && url === "/__dev/changes" && req.method === "GET") return reload.changes(req, res);
			if (url === "/__dev/search") return search(req, res);
			if (url === "/__dev/search/backups" || url.startsWith("/__dev/search/backups/")) {
				if (!searchCopies) fail(409, "Локальный CDN не подключён");
				return await searchCopies.handle(req, res, url.replace("/search/", "/"));
			}
			if (url === "/__dev/backups" || url.startsWith("/__dev/backups/")) {
				return await backups.handle(req, res, url);
			}
			if (url.startsWith("/__dev/skills/guide/")) return await guide(req, res, url);
			if (url.startsWith("/__dev/skills/")) return await handleOrder(req, res, url, website, backups);
			if (url === "/__dev/jobs" || url.startsWith("/__dev/jobs/")) return await handleJobs(req, res, url, website, backups);
			if (url === "/__dev/gold" || url.startsWith("/__dev/gold/")) {
				if (req.method !== "GET") fail(405, "Метод не поддерживается");
				const data = url === "/__dev/gold" ? listArticles(website) : loadArticle(website, url.slice(12), resolveFile);
				if (data.source && !data.ref) res.setHeader("ETag", version(data.source));
				res.setHeader("Content-Type", types[".json"]);
				return res.end(JSON.stringify(data));
			}
			if (req.method === "GET" || req.method === "HEAD") {
				const route = pageRoute(url);
				// Старая ссылка на превью паладина до переименования в PLD.html.
				if ((url === "/Redesign/PLDCards" || url === "/Redesign/PLDCards.html") &&
					!fs.existsSync(path.join(website, "Redesign", "PLDCards.html")) &&
					fs.existsSync(path.join(website, "Redesign", "PLD.html"))) {
					route.redirect = "/Redesign/PLD";
				}
				if (route.redirect) {
					const query = req.url.indexOf("?");
					const location = route.redirect + (query < 0 ? "" : req.url.slice(query));
					return res.writeHead(302, {Location: location}).end();
				}
				url = route.file;
			}
			const kind = /^\/GoldSaucer\/[\w-]+\.html$/.test(url) ? "gold"
				: /^\/DB\/Combo\/[A-Za-z0-9]+\.json$/.test(url) ? "combo"
				: /^\/DB\/Skills\/(?:[A-Za-z0-9]+\/)?[A-Za-z0-9]+\.json$/.test(url) ? "skills" : null;
			const write = req.method === "PUT";
			if (write) {
				if (!kind ||
					req.headers.origin !== "http://" + host || req.headers["content-type"] !== "application/json" ||
					req.headers["x-devtools"] !== kind) fail(403, "Запись запрещена");
			} else if (!["GET", "HEAD"].includes(req.method)) fail(405, "Метод не поддерживается");

			const parts = url.slice(1).split("/");
			let root = website;
			if (parts[0] === "DEVTools") {
				root = tools;
				parts.shift();
			} else if (cdn && /^\/CDN\/data\/(?:(?:GlobalSearch|UpdateFlags)\.json|icons\/[\w-]+\.png)$/i.test(url)) {
				root = cdn;
				parts.shift();
			} else if (!previewFile.test(url) && !/^\/(Assets\/(js|css|images)\/|DB\/|GoldSaucer\/[\w-]+\.html$|Page\/|[\w-]+\.html$|manifest\.json$)/.test(url)) {
				fail(404, "Файл не найден");
			}
			const type = types[path.extname(url).toLowerCase()];
			if (!type) fail(404, "Файл не найден");
			const file = resolveFile(root, parts);
			if (write) {
				const tag = await saveDatabase(req, file, backups, url, kind, website);
				return res.writeHead(204, {ETag: tag}).end();
			}
			res.setHeader("Content-Type", type);
			if (root === tools && type === types[".html"]) {
				res.setHeader("Content-Security-Policy", "script-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
			}
			if (req.method === "HEAD" && !kind) return res.end();
			if (/\.(html|css|js|json)$/i.test(url)) {
				const data = await fs.promises.readFile(file);
				// Следим за исходными файлами сайта, без вставок сервера и без редакторов.
				const preview = root !== tools && reload;
				const tag = (kind || preview) && version(data);
				if (kind) res.setHeader("ETag", tag);
				if (req.method === "HEAD") return res.end();
				if (preview) reload.track(url, tag);
				if (url.endsWith(".html")) {
					const html = localPage(data.toString("utf8"), url, Boolean(preview));
					return res.end(preview ? reload.inject(html, url) : html);
				}
				if (url === "/DB/Menu/Menu.json") {
					return res.end(data.toString("utf8").replace(/("link"\s*:\s*")\/"/g, '$1/index"'));
				}
				// Открываем редакторам функции отображения только в локальном ответе.
				if (req.url === "/Assets/js/core.js?devtools") {
					return res.end(data.toString("utf8") + "\nglobalThis.SiteCore = {loadJSON, groupSkills, card, renderCombos, skillIcon, loadUpdateFlags, skillStatus, markSkill};\n");
				}
				if (cdn && url === "/Assets/js/config.js") {
					return res.end(data.toString("utf8") + '\nCONFIG.SITE.PUBLIC_CDN = CONFIG.SITE.CDN;\nCONFIG.SITE.CDN = "/CDN";\n');
				}
				return res.end(data);
			}
			fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
		} catch (error) {
			const missing = ["ENOENT", "ENOTDIR"].includes(error.code);
			const status = error.status || (missing ? 404 : 500);
			if (status === 500) console.error(error);
			res.writeHead(status, {"Content-Type": "text/plain; charset=utf-8"});
			res.end(error.status ? error.message : missing ? "Файл не найден" : "Ошибка локального сервера");
		}
	});
	server.cdn = cdn;
	const reload = options.liveReload === false ? null : liveReload(server, {
		website, cdn,
		readVersion(url) {
			const localCdn = cdn && url.startsWith("/CDN/");
			const parts = url.slice(localCdn ? 5 : 1).split("/");
			return version(fs.readFileSync(resolveFile(localCdn ? cdn : website, parts)));
		},
	});
	return server;
}

module.exports = {createServer};

if (require.main === module) {
	const local = path.join(__dirname, "config.local.json");
	const options = {website: "../FFXIVJobGuideRU", cdn: "auto", port: 5500, liveReload: true, openBrowser: true};
	if (fs.existsSync(local)) Object.assign(options, JSON.parse(fs.readFileSync(local, "utf8").replace(/^\uFEFF/, "")));
	const server = createServer(options);
	server.on("error", error => {
		console.error(error.code === "EADDRINUSE" ? "Порт занят. Измените port в config.local.json." : error);
		process.exitCode = 1;
	});
	server.listen(options.port, "127.0.0.1", () => {
		const url = "http://127.0.0.1:" + server.address().port + "/";
		console.log("CDN       " + (server.cdn || "из настроек сайта"));
		if (options.openBrowser) openBrowser(url);
		console.log("DEVTools  " + url + "\nСайт      " + url + "index\nCtrl+C — остановить сервер");
	});
}
