"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {replaceFile, writeNewFile} = require("./backups");
const {roles, peaceful, details, editPage, newPage, newActions} = require("./job-pages");
const SkillData = require("../public/SkillEditor/model");
const registry = "Assets/js/core.js";
const navigation = "DB/Menu/Menu.json";
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const json = value => JSON.stringify(value, null, "\t") + "\n";
const key = code => "Page/" + code + ".html";
const pretty = slug => slug.replace(/([a-z])([A-Z])/g, "$1 $2");
const fail = (message, status = 422) => { throw Object.assign(Error(message), {status}); };
const rowPattern = /^\t([A-Z]{3}): (\{[^\r\n]+\}),\r?$/gm;

function resolve(root, name) {
	const parts = name.split("/");
	let file = root;
	for (const [i, part] of parts.entries()) {
		if (!/^[\w-]+(?:\.[a-z]+)?$/.test(part)) fail("Недопустимый путь");
		file = path.join(file, part);
		const info = fs.lstatSync(file, {throwIfNoEntry: false});
		if (i < parts.length - 1 ? !info?.isDirectory() : info && !info.isFile()) fail("Недоступен путь " + name);
	}
	return file;
}

function read(root, name, optional = false) {
	const file = resolve(root, name);
	if (!fs.existsSync(file)) {
		if (optional) return null;
		fail("Отсутствует " + name);
	}
	return fs.readFileSync(file, "utf8");
}

function catalog(root, onlyCode) {
	const core = read(root, registry), menu = read(root, navigation);
	const parsed = JSON.parse(menu.replace(/^\uFEFF/, ""));
	const groups = [...parsed.MenuDoWDoM, ...parsed.MenuDoHDoL];
	const records = new Map(), jobs = [], inputs = [core, menu];
	const registryBlock = core.match(/^const JOBS = \{[\s\S]*?^\};/m)?.[0];
	if (!registryBlock) fail("В core.js не найден JOBS");
	for (const match of registryBlock.matchAll(rowPattern)) {
		const [, code, object] = match;
		if (onlyCode && code !== onlyCode) continue;
		const info = JSON.parse(object.replace(/([{,] )?(\w+): /g, '$1"$2": '));
		if (!Object.hasOwn(roles, info.role) || !/^[a-z0-9]+$/i.test(info.name) || records.has(code)) fail("Проверьте запись core.js для " + code);
		const group = groups.find(g => g.name === roles[info.role]);
		const item = group?.jobs.find(j => j.link === code);
		if (!item) fail("Нет пункта меню для " + code);
		const page = read(root, key(code));
		inputs.push(page);
		const skills = "DB/Skills/" + (info.shared || info.role + "/" + info.name + ".json");
		const job = {code, role: info.role, label: item.name, slug: info.name, skills,
			roleActions: !!info.roleActions, combo: !!info.combo, hud: !!info.hud, ...details(page)};
		records.set(code, {job, info, page, raw: object});
		jobs.push(job);
	}
	// Сверке нужна одна страница. Версию для записи выдаём только после полной проверки каталога.
	if (onlyCode) return {jobs, core};
	if (!records.has("PLD") || jobs.length !== groups.flatMap(g => g.jobs).length) fail("core.js и меню профессий не совпадают");
	return {jobs, records, core, registryBlock, menu, groups, version: digest(JSON.stringify(inputs))};
}

function validate(input, old, jobs) {
	const {code, label, role, slug, description, links, combo, hud, pve, pvp} = input;
	if (typeof code !== "string" || !/^[A-Z]{3}$/.test(code) || /^(CON|AUX|NUL|PRN)$/.test(code)) fail("Введите код из трёх латинских букв");
	if (typeof label !== "string" || !/^[A-Za-z][A-Za-z0-9 '-]{1,47}$/.test(label) || label.trim() !== label) fail("Проверьте английское название");
	if (!Object.hasOwn(roles, role) || typeof role !== "string") fail("Выберите роль");
	if (typeof slug !== "string" || !/^[A-Za-z][A-Za-z0-9]{1,47}$/.test(slug) || /^(?:CON|AUX|NUL|PRN|COM\d|LPT\d|RoleActions|Craft|Gathering)$/i.test(slug)) fail("Проверьте имя файла");
	if (jobs.some(j => j.code !== code && (j.slug.toLowerCase() === slug.toLowerCase() || j.label.toLowerCase() === label.toLowerCase()))) fail("Такое имя уже используется");
	if (typeof description !== "string" || description.length > 12000) fail("Проверьте описание");
	if (!Array.isArray(links) || links.length !== (old ? old.links.length : 1)) fail("Проверьте количество заданий");
	for (const [i, url] of links.entries()) {
		if ((old && old.links[i] === url) || (!old && url === "")) continue;
		if (typeof url !== "string" || !/^https:\/\/[a-z0-9.-]+\/[^\s"<>\\]{0,1500}$/i.test(url)) fail("Укажите ссылку HTTPS на задание");
	}
	if (![combo, hud, pve, pvp].every(v => typeof v === "boolean") || !(pve || pvp)) fail("Оставьте хотя бы один режим");
	if (!pve) fail("Для запуска страницы ядру нужны активные умения PvE");
	if (!old && role === "LimitedJob") fail("Для новой Limited Job требуется отдельная схема в ядре сайта");
	if (peaceful(role) && (pvp || combo || hud)) fail("Для ремесла и сбора доступен только PvE");
	if (old) {
		if (old.tabs && ((!old.hasPve && pve) || (!old.hasPvp && pvp))) fail("На странице нет выбранного раздела");
		if (role !== old.role || slug !== old.slug) fail("Пути существующей профессии защищены");
		if (!old.tabs && (pvp !== old.pvp || pve !== old.pve || combo !== old.combo || hud !== old.hud)) fail("Страница использует особый шаблон");
	} else {
		for (const mode of ["pve", "pvp"]) {
			const n = input[mode + "Count"];
			if (input[mode] && (!Number.isInteger(n) || n < 1 || n > 150)) fail("Число умений от 1 до 150");
		}
		if (combo && input.pveCount < 2) fail("Для комбо нужны хотя бы два умения PvE");
	}
}

function patchMenu(menu, group, old, job) {
	const link = old ? old.code : group.jobs.at(-1).link;
	const pattern = new RegExp('\\{"name":\\s*"[^"]+",\\s*"link":\\s*"' + link + '"\\}');
	if (!pattern.test(menu)) fail("Изменился формат Menu.json");
	const item = '{"name": "' + job.label + '", "link": "' + job.code + '"}';
	return menu.replace(pattern, prev => old ? item : prev + ",\n\t\t\t\t" + item);
}

function patchGuide(html, group, old, job, icon) {
	const code = old ? old.code : group.jobs.at(-1).link;
	const li = [...html.matchAll(/<li\b[^>]*>(?:(?!<li\b)[\s\S])*?<\/li>/g)].find(m => m[0].includes("Page/" + code));
	if (!li) fail("Не найден пункт " + code + " в списке профессий");
	const before = group.jobs.find(item => item.link === code).name;
	const text = "<span>" + before + (peaceful(job.role) ? " " : "") + "<small>";
	if (!li[0].includes(text)) fail("Название в каталоге не совпадает с меню");
	let item = li[0].replace(text, text.replace(before, job.label));
	if (old) return html.replace(li[0], item);
	const indent = html.slice(0, li.index).match(/\n[ \t]*$/)?.[0] || "\n";
	item = item.replaceAll(code, job.code)
		.replace("/Assets/images/DoWDoM/Job/" + job.code + ".png", icon);
	return html.replace(li[0], li[0] + indent + item);
}

function plan(root, input) {
	const state = catalog(root);
	if (input?.version !== state.version) fail("Данные сайта изменились. Обновите список профессий.", 409);
	const job = input.job;
	if (!job || typeof input.create !== "boolean") fail("Не указана профессия");
	const record = state.records.get(job.code), old = record?.job;
	if (input.create && old) fail("Код уже занят");
	if (!input.create && !old) fail("Профессия не найдена");
	validate(job, old, state.jobs);
	const {code, slug, role} = job;
	const changes = [], warnings = [];
	const put = (name, value, create = false) => {
		const before = read(root, name, create);
		if (create && before !== null) fail("Файл уже существует: " + name);
		const after = before?.includes("\r\n") ? value.replace(/\r?\n/g, "\r\n") : value;
		if (before !== after) changes.push({name, before, after});
	};
	const info = old ? {...record.info} : {name: slug, role};
	if (!old && !peaceful(role)) info.roleActions = true;
	if (!old && peaceful(role)) info.shared = slug + ".json";
	if (job.label !== pretty(slug)) info.label = job.label;
	else delete info.label;
	for (const kind of ["combo", "hud"]) {
		if (!job[kind]) {
			delete info[kind];
			if (old?.[kind]) warnings.push("Файл " + kind.toUpperCase() + " останется на диске.");
			continue;
		}
		info[kind] = true;
		const name = "DB/" + (kind === "combo" ? "Combo" : "HUD") + "/" + slug + ".json";
		const available = read(root, name, true);
		if (available !== null) {
			if (!old) fail("Файл уже существует: " + name);
			if (!old[kind]) warnings.push("Повторно подключится существующий " + name);
			continue;
		}
		if (old?.[kind]) fail("Не найден " + name);
		let template;
		if (kind === "combo") {
			const keys = old ? Object.keys(JSON.parse(read(root, old.skills).replace(/^\uFEFF/, ""))).filter(k => /^PVE Skill \d+$/.test(k)) : ["PVE Skill 01", "PVE Skill 02"];
			if (keys.length < 2) fail("Недостаточно умений для комбо");
			template = {title: "Комбо", description: "", sequenceLabel: "Последовательность комбо", effectLabel: "Эффект",
				combos: [{layout: "paladin_02", steps: keys.slice(0,2).map(skill => ({skill})), effect: "Описание комбо"}]};
		} else template = {title: "Шкала профессии", sections: [{title: job.label, blocks: [{type: "text", content: "Описание шкалы"}]}]};
		put(name, json(template), true);
	}
	const icon = "/Assets/images/DoWDoM/Job/" + code + ".png";
	const hasIcon = fs.existsSync(path.join(root, icon));
	const illustration = hasIcon ? icon : "/Assets/images/icon/icon-32x32.png";
	if (!old) {
		const result = newPage(state.records.get("PLD").page, job, illustration);
		const skills = "DB/Skills/" + (info.shared || role + "/" + slug + ".json");
		put(skills, json(result.skills), true);
		put(key(code), result.page, true);
		if (!hasIcon) warnings.push("Добавьте иконку профессии " + icon + ". Пока используются временные изображения.");
		warnings.push("Стартовые умения и тексты нужно заполнить перед публикацией.");
		const map = read(root, "sitemap.xml", true);
		if (map) {
			if (!map.includes("</urlset>") || map.includes("/Page/" + code + "<")) fail("Проверьте sitemap.xml");
			put("sitemap.xml", map.replace("</urlset>", "\t<url>\n\t  <loc>https://ff14jobguide.ru/Page/" + code + "</loc>\n\t  <priority>0.64</priority>\n\t</url>\n</urlset>"));
		}
	} else {
		put(key(code), editPage(record.page, old, job));
		if (!old.pvp && job.pvp) {
			const source = read(root, old.skills);
			const rows = JSON.parse(source.replace(/^\uFEFF/, ""));
			if (!Object.keys(rows).some(key => /^PVP Skill \d+$/.test(key))) {
				Object.assign(rows, newActions(job, illustration, true, 1));
				put(old.skills, SkillData.serialize(rows, source));
				warnings.push("В базе нет умений PvP. Будет добавлена первая строка PvP для заполнения в редакторе.");
			}
		}
	}
	if (!old || job.label !== old.label) {
		const group = state.groups.find(g => g.name === roles[role]);
		const guide = peaceful(role) ? "CraftingGatheringGuide.html" : "JobGuide.html";
		put(guide, patchGuide(read(root, guide), group, old, job, illustration));
		put(navigation, patchMenu(state.menu, group, old, job));
		if (old) warnings.push("Название на картинке в шапке не меняется автоматически.");
	}
	if (!old || JSON.stringify(info) !== JSON.stringify(record.info)) {
		const text = "{" + Object.entries(info).map(([field, value]) => field + ": " + JSON.stringify(value)).join(", ") + "}";
		const updated = old ? state.registryBlock.replace("\t" + code + ": " + record.raw, "\t" + code + ": " + text)
			: state.registryBlock.replace(/\r?\n};/, "\n\t" + code + ": " + text + ",\n};");
		const core = state.core.replace(state.registryBlock, () => updated);
		if (core === state.core) fail("Не удалось обновить core.js");
		put(registry, core);
	}
	if (!changes.length) fail("Нет изменений для сохранения");
	return {changes, warnings, token: digest(JSON.stringify(changes))};
}

function commit(root, backups, changes, reason = "jobs") {
	const existing = changes.filter(item => item.before !== null);
	const saved = backups.snapshot(existing.map(item => item.name), reason);
	for (let i = 0; i < existing.length; i++) {
		if (digest(existing[i].before) !== saved.files[i].hash) fail("Файл изменился при создании копии", 409);
	}
	const written = [];
	try {
		for (const item of changes) {
			const file = resolve(root, item.name);
			if (read(root, item.name, true) !== item.before) fail("Изменился " + item.name, 409);
			if (item.before === null) writeNewFile(file, item.after);
			else replaceFile(file, item.after);
			written.push(item);
		}
		return {backup: saved.id, files: changes.map(item => item.name)};
	} catch (error) {
		const skipped = [];
		for (const item of written.reverse()) {
			try {
				const file = resolve(root, item.name);
				if (read(root, item.name, true) !== item.after) { skipped.push(item.name); continue; }
				if (item.before === null) fs.unlinkSync(file);
				else replaceFile(file, item.before);
			} catch { skipped.push(item.name); }
		}
		if (skipped.length) fail("Проверьте файлы после неполного отката: " + skipped.join(", ") + ". Копия " + saved.id, 409);
		throw error;
	}
}

async function handleJobs(req, res, url, root, backups) {
	res.setHeader("Content-Type", "application/json; charset=utf-8");
	if (url === "/__dev/jobs" && req.method === "GET") {
		const {jobs, version} = catalog(root);
		return res.end(JSON.stringify({jobs, roles, version}));
	}
	if (!["/__dev/jobs/plan", "/__dev/jobs/save"].includes(url) || req.method !== "POST" ||
		req.headers.origin !== "http://" + req.headers.host || req.headers["x-devtools"] !== "jobs" ||
		req.headers["content-type"] !== "application/json") fail("Запрос отклонён", 403);
	let body = "";
	req.setEncoding("utf8");
	for await (const chunk of req) {
		body += chunk;
		if (body.length > 36000) fail("Слишком большой запрос", 413);
	}
	let input;
	try { input = JSON.parse(body); } catch { fail("Некорректный запрос", 400); }
	const {changes, warnings, token} = plan(root, input);
	if (url.endsWith("/plan")) return res.end(JSON.stringify({token, warnings, changes: changes.map(({name, before, after}) => ({
		name, create: before === null, bytes: Buffer.byteLength(after),
	}))}));
	if (input.token !== token) fail("План изменился. Проверьте файлы повторно.", 409);
	res.end(JSON.stringify(commit(root, backups, changes)));
}

module.exports = {handleJobs, catalog, plan, commit, read};
