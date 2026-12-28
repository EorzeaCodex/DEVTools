"use strict";

const http = require("node:http");
const {createBackups, replaceFile} = require("./backups");
const {liveReload, openBrowser} = require("./live-reload");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {validateCombo} = require("./public/ComboEditor/validation.js");

const {listArticles, loadArticle} = require("./gold-saucer");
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

async function saveDatabase(req, file, backups, url, kind) {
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
	const source = current.toString("utf8").replace(/^\uFEFF/, "");
	try {
		const data = JSON.parse(json);
		if (kind === "gold") {
			if (typeof data?.body !== "string") fail(422, "Ожидается содержимое статьи");
			json = GSArticle.replace(current.toString("utf8"), data.body);
		} else {
			const original = JSON.parse(source);
			if (kind === "skills") {
				SkillData.validate(data, original);
				json = (current[0] === 0xef ? "\uFEFF" : "") + SkillData.serialize(data, source);
			} else validateCombo(data, original);
		}
	} catch (error) {
		fail(422, error instanceof SyntaxError ? "Некорректный JSON" : error.message);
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

function createServer(options, backupBase = __dirname) {
	const website = fs.realpathSync(path.resolve(__dirname, options.website));
	const tools = path.join(__dirname, "public");
	const backups = createBackups(website, backupBase);
	const cdn = options.cdn ? fs.realpathSync(path.resolve(__dirname, options.cdn)) : null;
	resolveFile(website, ["Assets", "js", "config.js"]);
	resolveFile(tools, ["DEVPage.html"]);
	const server = http.createServer(async (req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader("X-Frame-Options", "DENY");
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
			if (reload && url === "/__dev/changes" && req.method === "GET") return reload.changes(req, res);
			if (url === "/__dev/backups" || url.startsWith("/__dev/backups/")) {
				return await backups.handle(req, res, url);
			}
			if (url === "/__dev/gold" || url.startsWith("/__dev/gold/")) {
				if (req.method !== "GET") fail(405, "Метод не поддерживается");
				const data = url === "/__dev/gold" ? listArticles(website) : loadArticle(website, url.slice(12), resolveFile);
				if (data.source && !data.ref) res.setHeader("ETag", version(data.source));
				res.setHeader("Content-Type", types[".json"]);
				return res.end(JSON.stringify(data));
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

			if (url === "/DEVTools") return res.writeHead(302, {Location: "/DEVTools/"}).end();
			if (url === "/DEVTools/") url += "DEVPage.html";
			if (url.endsWith("/")) url += "index.html";
			if (/^\/(?:(?:Page|GoldSaucer)\/)?[\w-]+$/.test(url)) url += ".html";

			const parts = url.slice(1).split("/");
			let root = website;
			if (parts[0] === "DEVTools") {
				root = tools;
				parts.shift();
			} else if (parts[0] === "CDN" && cdn && parts[1] === "data") {
				root = cdn;
				parts.shift();
			} else if (!/^\/(Assets\/(js|css|images)\/|DB\/|GoldSaucer\/[\w-]+\.html$|Page\/|[\w-]+\.html$|manifest\.json$)/.test(url)) {
				fail(404, "Файл не найден");
			}
			const type = types[path.extname(url).toLowerCase()];
			if (!type) fail(404, "Файл не найден");
			const file = resolveFile(root, parts);
			if (write) {
				const tag = await saveDatabase(req, file, backups, url, kind);
				return res.writeHead(204, {ETag: tag}).end();
			}
			res.setHeader("Content-Type", type);
			if (reload && url.endsWith(".html") && req.method === "GET") {
				return res.end(reload.inject(await fs.promises.readFile(file, "utf8"), url));
			}
			if (kind) {
				const data = fs.readFileSync(file);
				res.setHeader("ETag", version(data));
				return res.end(data);
			}
			if (cdn && url === "/Assets/js/config.js") {
				return res.end(fs.readFileSync(file, "utf8") + '\nCONFIG.SITE.CDN = "/CDN";\n');
			}
			if (req.method === "HEAD") return res.end();
			fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
		} catch (error) {
			const missing = ["ENOENT", "ENOTDIR"].includes(error.code);
			const status = error.status || (missing ? 404 : 500);
			if (status === 500) console.error(error);
			res.writeHead(status, {"Content-Type": "text/plain; charset=utf-8"});
			res.end(error.status ? error.message : missing ? "Файл не найден" : "Ошибка локального сервера");
		}
	});
	const reload = options.liveReload === false ? null : liveReload(server, {website, tools, cdn});
	return server;
}

module.exports = {createServer};

if (require.main === module) {
	const local = path.join(__dirname, "config.local.json");
	const options = {website: "../FFXIVJobGuideRU", cdn: null, port: 5500, liveReload: true, openBrowser: true};
	if (fs.existsSync(local)) Object.assign(options, JSON.parse(fs.readFileSync(local, "utf8").replace(/^\uFEFF/, "")));
	const server = createServer(options);
	server.on("error", error => {
		console.error(error.code === "EADDRINUSE" ? "Порт занят. Измените port в config.local.json." : error);
		process.exitCode = 1;
	});
	server.listen(options.port, "127.0.0.1", () => {
		const url = "http://127.0.0.1:" + server.address().port + "/";
		if (options.openBrowser) openBrowser(url + "DEVTools/");
		console.log("DEVTools  " + url + "DEVTools/\nСайт      " + url + "\nCtrl+C — остановить сервер");
	});
}
