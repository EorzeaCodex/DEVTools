"use strict";

const crypto = require("node:crypto");
const {catalog, read, commit} = require("./jobs");
const SkillData = require("../public/SkillEditor/model");
const SkillOrder = require("../public/SkillEditor/order");
const {validateReferences} = require("../public/ComboEditor/validation");
const {localTables} = require("./se-guide");
const {section} = SkillOrder;

const digest = value => crypto.createHash("sha256").update(value).digest("hex");
function fail(message, status = 422) {
	throw Object.assign(Error(message), {status});
}

// Оставляем id на месте. Часть ролевых умений есть только у некоторых профессий.
function updatePage(html, mapping, changes, additions = {}, placed = new Set()) {
	const active = html.replace(/<!--[\s\S]*?-->/g, "");
	const rows = /<!--[\s\S]*?-->|^[\t ]*<tr\b[^>\r\n]*\bdb-[\w-]+="([^"]+)"[^>\r\n]*>\s*<\/tr>[\t ]*(?:\r?\n)?/gm;
	const groups = new Map();
	for (const [, key] of html.matchAll(rows)) {
		if (!mapping.has(key) && !changes.has(key)) continue;
		const group = section(key);
		if (!groups.has(group)) groups.set(group, []);
		groups.get(group).push(key);
	}
	for (const [, key] of active.matchAll(/<tr\b[^>]*\bdb-[\w-]+="([^"]+)"/g)) {
		if (changes.has(key) && !groups.get(section(key))?.includes(key)) {
			fail("Нестандартная разметка строки " + key + ". Проверьте HTML перед перенумерацией.");
		}
	}
	// В общей базе образец определяет страницы, на которых нужна новая строка.
	// Дополнительные места создаём в конце таблицы, затем назначаем ключи по порядку.
	const extra = new Map(), ids = new Set([...active.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
	const originals = new Map([...html.matchAll(rows)].filter(m => m[1]).map(m => [m[1], m[0]]));
	for (const [key, template] of Object.entries(additions)) {
		if (!originals.has(template)) continue;
		const keys = groups.get(section(template));
		const last = keys.findLast(k => originals.has(k));
		const row = originals.get(last);
		const id = row.match(/\bid="([^"]*?)(\d+)"/);
		if (!id) fail("Нет числового id у строки " + last);
		let n = Number(id[2]), nextId;
		if (!Number.isSafeInteger(n) || n > 999999) fail("Проверьте id строки " + last);
		do { nextId = id[1] + String(++n).padStart(2, "0"); } while (ids.has(nextId));
		ids.add(nextId);
		const copy = row.replace(id[0], 'id="' + nextId + '"').replace('="' + last + '"', '="' + key + '"');
		if (!extra.has(last)) extra.set(last, []);
		extra.get(last).push({key, row: copy});
		keys.push(key);
		placed.add(key);
	}
	const targets = new Map();
	for (const keys of groups.values()) {
		if (!keys.some(k => changes.has(k))) continue;
		if (new Set(keys).size !== keys.length) fail("Повторяющийся ключ в HTML: " + keys[0]);
		const kept = keys.filter(k => mapping.has(k));
		const numeric = key => Number(key.split(" ").at(-1));
		const sorted = [...kept].sort((a, b) => numeric(a) - numeric(b));
		const ordered = [...kept].sort((a, b) => numeric(mapping.get(a)) - numeric(mapping.get(b)));
		// Не меняем особый порядок ролевых строк при обычном сдвиге номеров.
		const changed = new Set(sorted.filter((k, i) => ordered[i] !== k));
		const moved = ordered.filter(k => changed.has(k));
		let i = 0;
		const next = kept.map(k => mapping.get(changed.has(k) ? moved[i++] : k));
		keys.forEach((key, index) => targets.set(key, next[index]));
	}
	function assign(row, key) {
		if (!targets.has(key)) return row;
		const target = targets.get(key);
		return target ? row.replace('="' + key + '"', '="' + target + '"') : "";
	}
	return html.replace(rows, (row, key) => {
		const more = extra.get(key) || [];
		return assign(row, key) + more.map(item => assign(item.row, item.key)).join("");
	});
}

function updateCombo(text, changes, mapping, replacements, missing) {
	const remap = (key, ref) => {
		if (!["skill", "previous", "alternate"].includes(key) || !changes.has(ref)) return ref;
		if (changes.get(ref)) return changes.get(ref);
		const replacement = replacements[ref];
		if (!mapping.has(replacement) || section(replacement) !== section(ref)) {
			missing.add(ref);
			return ref;
		}
		return mapping.get(replacement);
	};
	const expected = JSON.parse(text.replace(/^\uFEFF/, ""), remap);
	if (!missing.size) {
		try { validateReferences(expected, new Set(mapping.values())); }
		catch (error) { fail(error.message); }
	}
	const result = text.replace(/("(skill|previous|alternate)"\s*:\s*")([^"\\]+)"/g,
		(_, prefix, key, ref) => prefix + remap(key, ref) + '"');
	if (JSON.stringify(JSON.parse(result.replace(/^\uFEFF/, ""))) !== JSON.stringify(expected)) fail("Проверьте ссылки в файле комбо");
	return result;
}

// Состав общей базы сохраняется. Меняем только ссылки на существующие
// ролевые умения в пределах одного раздела выбранной страницы.
function prepareRolePage(root, input, jobs, name, before, original) {
	const {rolePage, data, order} = input;
	const job = jobs.find(j => j.code === rolePage.code);
	if (!job || input.code !== "roles" || !Array.isArray(order)) fail("Проверьте страницу профессии");
	const page = "Page/" + job.code + ".html";
	const html = read(root, page);
	const keys = [];
	const next = html.replace(/<!--[\s\S]*?-->|(<tr\b[^>]*?\sdb-(?:role-action|role-traits|pvp-actions)\s*=\s*["'])([^"']+)(["'])/gi,
		(match, start, key, quote) => {
			if (!start) return match;
			const target = order[keys.length];
			if (!SkillData.isSkill(original[key]) || typeof target !== "string" || section(key) !== section(target)) {
				fail("Нельзя менять состав или раздел ролевых умений");
			}
			keys.push(key);
			return start + target + quote;
		});
	if (JSON.stringify(keys) !== JSON.stringify(rolePage.keys)) fail("Ролевые умения на странице изменились. Обновите редактор.", 409);
	if (keys.length !== order.length || new Set(order).size !== keys.length || !order.every(k => keys.includes(k)) || html === next) {
		fail("Неверный порядок ролевых умений");
	}
	try { SkillData.validate(data, original); } catch (error) { fail(error.message); }
	const files = [{name: page, before: html, after: next}];
	const edited = Object.keys(original).filter(key => JSON.stringify(data[key]) !== JSON.stringify(original[key]));
	if (edited.some(key => !keys.includes(key))) fail("Умение отсутствует на этой странице");
	const after = edited.length ? SkillData.serialize(data, before) : before;
	if (edited.length) files.push({name, before, after});
	const token = digest(JSON.stringify([page, html, next, before, after]));
	return {files, missing: [], token, etag: '"' + digest(after) + '"'};
}

function prepare(root, input, tag) {
	const {code, data, order, additions = {}, replacements = {}} = input;
	const {jobs} = catalog(root);
	const roles = code === "roles";
	const job = jobs.find(j => j.code === code);
	if (!roles && !job) fail("Неизвестная профессия");
	const name = roles ? "DB/Skills/RoleActions.json" : job.skills;
	const before = read(root, name);
	if (tag !== '"' + digest(before) + '"') fail("База умений изменилась на диске. Обновите редактор.", 412);
	const original = JSON.parse(before.replace(/^\uFEFF/, ""));
	if (input.rolePage) return prepareRolePage(root, input, jobs, name, before, original);
	let arranged;
	try {
		if (!additions || Array.isArray(additions) || typeof additions !== "object" || Object.keys(additions).length > 150) {
			throw Error("Недопустимый список новых умений");
		}
		let baseline = original;
		for (const [key, template] of Object.entries(additions)) {
			if (typeof template !== "string" || !Object.hasOwn(original, template) || !Array.isArray(order) || !order.includes(key)) {
				throw Error("Не найден образец нового умения");
			}
			baseline = SkillOrder.insert(baseline, template, key, SkillOrder.newRow(original[template]));
			if (!SkillData.isSkill(data[key])) throw Error("Нет данных нового умения");
			SkillOrder.validateNew(data[key], SkillData);
		}
		SkillData.validate(data, baseline);
		// Порядок исходных полей определяет сервер. Не доверяем порядку ключей в запросе.
		const rows = Object.fromEntries(Object.keys(baseline).map(key => [key, data[key]]));
		arranged = SkillOrder.arrange(rows, order);
	} catch (error) { fail(error.message); }
	const {output, changes, mapping} = arranged;
	if (!changes.size) fail("Порядок умений не изменился");
	const after = SkillData.serialize(output, before);
	const files = [{name, before, after}];
	const affected = roles ? jobs : jobs.filter(j => j.skills === name);
	const dependencies = [], placed = new Set();
	const missing = new Set();
	if (!replacements || typeof replacements !== "object") fail("Проверьте замены в комбо");
	for (const entry of affected) {
		const page = "Page/" + entry.code + ".html";
		const html = read(root, page);
		const next = updatePage(html, mapping, changes, additions, placed);
		dependencies.push([page, digest(html)]);
		if (html !== next) files.push({name: page, before: html, after: next});
		if (roles || ![...changes.keys()].some(k => section(k) === "PVE Skill")) continue;
		const combo = "DB/Combo/" + entry.slug + ".json";
		const text = read(root, combo, true);
		if (text === null && entry.combo) fail("Не найден " + combo);
		if (text === null) continue;
		dependencies.push([combo, digest(text)]);
		const updated = updateCombo(text, changes, mapping, replacements, missing);
		if (text !== updated || missing.size) files.push({name: combo, before: text, after: updated});
	}
	if (placed.size !== Object.keys(additions).length) fail("Не найдена строка образца в HTML. Проверьте раздел.");
	const token = digest(JSON.stringify([name, tag, order, additions, after, dependencies]));
	return {files, missing: [...missing], token, etag: '"' + digest(after) + '"'};
}

// Список и порядок зависят от разметки конкретной страницы. Иконки job_class
// описывают строку и не определяют, где она используется.
function rolePages(root) {
	const {jobs} = catalog(root);
	const pages = {};
	for (const {code} of jobs) {
		const page = read(root, "Page/" + code + ".html", true) || "";
		const html = page.replace(/<!--[\s\S]*?-->/g, "");
		const rows = html.matchAll(/<tr\b[^>]*?\sdb-(?:role-action|role-traits|pvp-actions)\s*=\s*["']([^"']+)["']/gi);
		pages[code] = [...new Set(Array.from(rows, match => match[1]))];
	}
	return pages;
}

async function handleOrder(req, res, url, root, backups) {
	if (url === "/__dev/skills/roles" && req.method === "GET") {
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		return res.end(JSON.stringify(rolePages(root)));
	}
	if (!["/__dev/skills/plan", "/__dev/skills/save"].includes(url) || req.method !== "POST" ||
		req.headers.origin !== "http://" + req.headers.host || req.headers["x-devtools"] !== "skills" ||
		req.headers["content-type"] !== "application/json") fail("Запрос отклонён", 403);
	let body = "";
	req.setEncoding("utf8");
	for await (const chunk of req) {
		body += chunk;
		if (body.length > 512 * 1024) fail("Слишком большой запрос", 413);
	}
	let input;
	try { input = JSON.parse(body); } catch { fail("Некорректный запрос", 400); }
	if (!input?.data) fail("Нет данных умений");
	const {files, missing, token, etag} = prepare(root, input, req.headers["if-match"]);
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	if (url.endsWith("/plan")) return res.end(JSON.stringify({token, missing, files: files.map(f => f.name)}));
	if (token !== input.token) fail("Зависимые файлы изменились. Проверьте список ещё раз.", 409);
	if (missing.length) fail("Выберите замену в комбо для " + missing.join(", "));
	const result = commit(root, backups, files, "skills");
	const code = input.rolePage?.code || input.code;
	const page = files.find(file => file.name === "Page/" + code + ".html");
	if (page) result.local = localTables(page.after);
	res.setHeader("ETag", etag);
	res.end(JSON.stringify(result));
}

module.exports = {handleOrder, prepare, updatePage};

