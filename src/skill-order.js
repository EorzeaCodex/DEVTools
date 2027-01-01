"use strict";

const crypto = require("node:crypto");
const {catalog, read, commit} = require("./jobs");
const SkillData = require("../public/SkillEditor/model");
const SkillOrder = require("../public/SkillEditor/order");
const {validateReferences} = require("../public/ComboEditor/validation");
const {tablesFor, roleConfig, rolePages} = require("./site-data");
const {section} = SkillOrder;

const digest = value => crypto.createHash("sha256").update(value).digest("hex");
function fail(message, status = 422) {
	throw Object.assign(Error(message), {status});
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

function prepare(root, input, tag) {
	const {code, data, order, additions = {}, replacements = {}} = input;
	const state = catalog(root);
	const {jobs} = state;
	const roles = code === "roles";
	if (input.rolePage) fail("Порядок общих умений определяет ядро сайта");
	const job = jobs.find(j => j.code === code);
	if (!roles && !job) fail("Неизвестная профессия");
	const name = roles ? "DB/Skills/RoleActions.json" : job.skills;
	const before = read(root, name);
	if (tag !== '"' + digest(before) + '"') fail("База умений изменилась на диске. Обновите редактор.", 412);
	const original = JSON.parse(before.replace(/^\uFEFF/, ""));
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
		SkillData.validate(data, baseline, name.split("/").pop());
		// Порядок исходных полей определяет сервер. Не доверяем порядку ключей в запросе.
		const rows = Object.fromEntries(Object.keys(baseline).map(key => [key, data[key]]));
		arranged = SkillOrder.arrange(rows, order, roles);
		SkillData.checkNumbers(arranged.output);
	} catch (error) { fail(error.message); }
	const {output, changes, mapping} = arranged;
	if (!changes.size) fail("Порядок умений не изменился");
	if (roles) {
		const fixed = new Set(Object.values(roleConfig(state.core)).flatMap(role => [...role.pvp, ...(role.pve || [])]));
		const used = new Set(Object.values(rolePages(root, state, output)).flat());
		for (const [key, next] of changes) {
			if (!next && fixed.has(key)) fail("Ключ закреплён в core.js: " + key);
			if (next && !used.has(next)) fail("Ядро не выводит новое умение. Проверьте раздел и поля роли.");
		}
	}
	const primary = job?.tabs ? /^PVE Skill \d+$/ : /^Action \d+$/;
	if (!roles && !Object.keys(output).some(key => primary.test(key))) fail("Оставьте хотя бы одно активное умение");
	if (job?.pvp && !Object.keys(output).some(key => /^PVP Skill \d+$/.test(key))) {
		fail("Оставьте хотя бы одно активное умение PvP или отключите PvP в редакторе профессий.");
	}
	const after = SkillData.serialize(output, before);
	const files = [{name, before, after}];
	const affected = jobs.filter(j => j.skills === name);
	const dependencies = [state.version];
	const missing = new Set();
	if (!replacements || typeof replacements !== "object") fail("Проверьте замены в комбо");
	for (const entry of affected) {
		if (![...changes.keys()].some(k => section(k) === "PVE Skill")) continue;
		const combo = "DB/Combo/" + entry.slug + ".json";
		const text = read(root, combo, true);
		if (text === null && entry.combo) fail("Не найден " + combo);
		if (text === null) continue;
		dependencies.push([combo, digest(text)]);
		const updated = updateCombo(text, changes, mapping, replacements, missing);
		if (text !== updated || missing.size) files.push({name: combo, before: text, after: updated});
	}
	const token = digest(JSON.stringify([name, tag, order, additions, after, dependencies]));
	const local = roles ? undefined : tablesFor(job, output, job.roleActions ? rolePages(root, state)[code] : []);
	return {files, local, missing: [...missing], token, etag: '"' + digest(after) + '"'};
}

async function handleOrder(req, res, url, root, backups) {
	if (url === "/__dev/skills/roles" && req.method === "GET") {
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		return res.end(JSON.stringify(rolePages(root, catalog(root))));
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
	const {files, local, missing, token, etag} = prepare(root, input, req.headers["if-match"]);
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	if (url.endsWith("/plan")) return res.end(JSON.stringify({token, missing, files: files.map(f => f.name)}));
	if (token !== input.token) fail("Зависимые файлы изменились. Проверьте список ещё раз.", 409);
	if (missing.length) fail("Выберите замену в комбо для " + missing.join(", "));
	const result = commit(root, backups, files, "skills");
	if (local) result.local = local;
	res.setHeader("ETag", etag);
	res.end(JSON.stringify(result));
}

module.exports = {handleOrder, prepare};

