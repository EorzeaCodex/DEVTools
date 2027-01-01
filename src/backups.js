"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const allowed = /^(?:Assets\/js\/core\.js|sitemap\.xml|(?:(?:Page|GoldSaucer)\/)?[\w-]+\.html|DB\/(?:[\w-]+\/){0,2}[\w-]+\.json)$/;
const validId = /^\d{13}-[a-f0-9]{16}$/;
const digest = data => crypto.createHash("sha256").update(data).digest("hex");

function fail(status, message) {
	throw Object.assign(new Error(message), {status});
}

// Читаем только обычные файлы. Каждый компонент пути проверяем отдельно.
function directory(parent, name, create = false) {
	const dir = path.join(parent, name);
	if (create && !fs.existsSync(dir)) fs.mkdirSync(dir);
	const info = fs.lstatSync(dir);
	if (!info.isDirectory() || info.isSymbolicLink()) fail(403, "Недопустимый каталог");
	return dir;
}

function read(file) {
	const info = fs.lstatSync(file, {throwIfNoEntry: false});
	if (!info) return null;
	if (!info.isFile() || info.isSymbolicLink()) fail(403, "Недопустимый файл");
	return fs.readFileSync(file);
}

function listFiles(root, prefix = "") {
	const names = [];
	for (const item of fs.readdirSync(root, {withFileTypes: true})) {
		const name = prefix + item.name;
		if (item.isFile() && allowed.test(name)) names.push(name);
		if (item.isDirectory() && (name === "Page" || name === "GoldSaucer" || name === "DB" || /^DB\/[\w-]+(?:\/[\w-]+)?$/.test(name))) {
			names.push(...listFiles(path.join(root, item.name), name + "/"));
		}
	}
	return names;
}

// Удаляем незавершённую запись только после успешного эксклюзивного открытия.
function writeNewFile(file, bytes) {
	const fd = fs.openSync(file, "wx");
	try {
		try {
			fs.writeFileSync(fd, bytes);
			fs.fsyncSync(fd);
		} finally {
			fs.closeSync(fd);
		}
	} catch (error) {
		fs.unlinkSync(file);
		throw error;
	}
}

function replaceFile(file, bytes) {
	const tmp = file + "." + crypto.randomUUID() + ".tmp";
	writeNewFile(tmp, bytes);
	try {
		fs.renameSync(tmp, file);
	} finally {
		if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
	}
}

function createBackups(website, storage, searchOnly = false) {
	const permitted = name => searchOnly ? name === "data/GlobalSearch.json" : allowed.test(name);
	const key = digest(searchOnly ? "search:" + website : website).slice(0, 16);

	function folder() {
		const parent = directory(directory(storage, "temp", true), "backups", true);
		return directory(parent, key, true);
	}

	function source(name) {
		if (typeof name !== "string" || !permitted(name)) fail(400, "Недопустимый путь");
		const parts = name.split("/");
		const base = parts.pop();
		const parent = parts.reduce((dir, part) => directory(dir, part), website);
		const file = path.join(parent, base);
		const bytes = read(file);
		return {file, bytes, hash: bytes ? digest(bytes) : null};
	}

	function snapshot(names, reason, note = "") {
		if (!Array.isArray(names) || !names.length || names.length > (reason === "skills" ? 64 : 12) || new Set(names).size !== names.length ||
			typeof note !== "string" || note.length > 120) fail(400, "Проверьте список файлов и подпись");
		const inputs = names.map(name => {
			const {bytes, hash} = source(name);
			if (!bytes) fail(404, "Файл отсутствует: " + name);
			return {name, bytes, hash};
		});
		const date = Date.now();
		const id = date + "-" + crypto.randomBytes(8).toString("hex");
		const dir = path.join(folder(), id);
		fs.mkdirSync(dir);
		const written = new Set();
		try {
			const files = inputs.map(({name, bytes, hash}) => {
				const dest = path.join(dir, hash);
				if (!written.has(dest)) {
					writeNewFile(dest, bytes);
					written.add(dest);
				}
				return {name, hash, size: bytes.length};
			});
			const entry = {id, date, reason, note: note.trim(), files};
			writeNewFile(path.join(dir, "manifest.json"), JSON.stringify(entry, null, 2));
			return entry;
		} catch (error) {
			// Убираем только файлы, созданные этой попыткой резервного копирования.
			for (const file of written) fs.unlinkSync(file);
			fs.rmdirSync(dir);
			throw error;
		}
	}

	function manifest(id) {
		if (typeof id !== "string" || !validId.test(id)) fail(400, "Неверная копия");
		const raw = read(path.join(directory(folder(), id), "manifest.json"));
		if (!raw) return null;
		let entry;
		try { entry = JSON.parse(raw); } catch { fail(409, "Повреждена запись истории"); }
		if (entry?.id !== id || entry.date !== Number(id.slice(0, 13)) || !Array.isArray(entry.files) || !entry.files.length ||
			entry.files.some(file => typeof file?.name !== "string" || (!permitted(file.name) && (searchOnly || file.name !== "Assets/js/Core/CoreJob.js")) ||
				typeof file.hash !== "string" || !/^[a-f0-9]{64}$/.test(file.hash) ||
				!Number.isSafeInteger(file.size) || file.size < 0)) fail(409, "Повреждена запись истории");
		if (new Set(entry.files.map(file => file.name)).size !== entry.files.length) fail(409, "Повторяются файлы в записи истории");
		return entry;
	}

	function history() {
		const entries = [];
		const damaged = [];
		for (const id of fs.readdirSync(folder()).filter(id => validId.test(id)).sort().reverse()) {
			try {
				const entry = manifest(id);
				if (entry) entries.push({...entry, deleteToken: digest(JSON.stringify(entry))});
				else damaged.push(id);
			} catch {
				damaged.push(id);
			}
		}
		const names = searchOnly ? ["data/GlobalSearch.json"] : listFiles(website);
		if (!searchOnly && fs.existsSync(path.join(website, "Assets/js/core.js"))) names.push("Assets/js/core.js");
		return {names: names.sort(), entries, damaged};
	}

	function removeBackup(id, token) {
		const entry = manifest(id);
		if (!entry) fail(404, "Копия не найдена. Обновите список.");
		if (token !== digest(JSON.stringify(entry))) fail(409, "Состав копии изменился. Обновите список.");
		const dir = directory(folder(), id);
		// В одной копии одинаковые версии разных файлов хранятся один раз.
		const hashes = new Set(entry.files.map(file => file.hash));
		const contents = fs.readdirSync(dir, {withFileTypes: true});
		if (contents.length !== hashes.size + 1 || contents.some(item =>
			!item.isFile() || (item.name !== "manifest.json" && (!/^[a-f0-9]{64}$/.test(item.name) || !hashes.has(item.name))))) {
			fail(409, "Неожиданное содержимое папки. Удаление отменено.");
		}
		for (const hash of hashes) fs.unlinkSync(path.join(dir, hash));
		fs.unlinkSync(path.join(dir, "manifest.json"));
		fs.rmdirSync(dir);
		return {id};
	}

	function inspect(id, name) {
		const item = manifest(id)?.files.find(f => f.name === name);
		if (!item || typeof item.hash !== "string" || !/^[a-f0-9]{64}$/.test(item.hash)) fail(404, "Нет такого файла в копии");
		const saved = read(path.join(directory(folder(), id), item.hash));
		if (!saved || saved.length !== item.size || digest(saved) !== item.hash) fail(409, "Копия повреждена. Восстановление отменено.");
		const current = source(name);
		return {saved, current, identical: current.hash === item.hash,
			token: digest(JSON.stringify([id, name, item.hash, current.hash]))};
	}

	async function handle(req, res, url) {
		const address = new URL(req.url, "http://localhost");
		let result;
		if (req.method === "GET" && url === "/__dev/backups") {
			result = history();
		} else if (req.method === "GET" && url === "/__dev/backups/preview") {
			const {saved, current, identical, token} = inspect(address.searchParams.get("id"), address.searchParams.get("name"));
			result = {saved: saved.toString(), current: current.bytes?.toString() ?? null, identical, token};
		} else {
			if (req.method !== "POST" || req.headers.origin !== "http://" + req.headers.host ||
				req.headers["x-devtools"] !== "backups" || req.headers["content-type"] !== "application/json") {
				fail(403, "Запрос отклонён");
			}
			let body = "";
			req.setEncoding("utf8");
			for await (const chunk of req) {
				body += chunk;
				if (body.length > 8192) fail(413, "Слишком большой запрос");
			}
			let input;
			try { input = JSON.parse(body); } catch { fail(400, "Некорректный запрос"); }
			if (!input) fail(400, "Пустой запрос");
			if (url === "/__dev/backups") {
				result = snapshot(input.names, "manual", input.note);
			} else if (url === "/__dev/backups/delete") {
				result = removeBackup(input.id, input.token);
			} else if (url === "/__dev/backups/restore") {
				const {id, name} = input;
				const {saved, current, identical, token} = inspect(id, name);
				if (token !== input.token) fail(409, "Файл изменился после сравнения. Обновите историю и сравните ещё раз.");
				if (identical) fail(409, "Версии совпадают");
				if (current.bytes) {
					const undo = snapshot([name], "restore");
					if (undo.files[0].hash !== current.hash || source(name).hash !== current.hash) fail(409, "Файл изменился во время восстановления");
					replaceFile(current.file, saved);
				} else {
					writeNewFile(current.file, saved);
				}
				result = {name};
			} else fail(404, "Неизвестная операция");
		}
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		res.end(JSON.stringify(result));
	}

	return {handle, snapshot};
}

module.exports = {createBackups, replaceFile, writeNewFile, directory, read};
