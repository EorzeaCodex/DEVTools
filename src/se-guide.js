"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const {catalog} = require("./jobs");
const {sameSkill} = require("../public/SkillEditor/guide-diff");
const {directory, read: readFile, replaceFile} = require("./backups");

const combatSections = {
	onlyaction: "PVE Skill", onlytrait: "Trait", rollcommonaction: "Role Action",
	rollcommontrait: "Role Traits", pvp_onlyaction: "PVP Skill", pvp_limitbreak: "PVP Skill LB",
	pvp_commononlyaction: "PVP Actions", pvp_roleaction: "PVP Role Action",
	card_action: "Arcana", ninja_onlyaction: "Ninjutsu", samurai_onlyaction: "Jyutsu",
	dancer_onlyaction: "Step Actions", pet_eos: "Pet Actions", pet: "Pet Action",
};
const tradeSections = {
	Craft: {onlyaction: "Action", meisteraction: "Specialist Actions", trait: "Traits"},
	Gathering: {onlyaction: "Action", addaction: "Gatherer Role", trait: "Gatherer Traits"},
};

function fail(message, status = 502) {
	throw Object.assign(Error(message), {status});
}

function text(html) {
	const entities = {amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " "};
	return html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
		.replace(/&(amp|quot|apos|lt|gt|nbsp|#x[\da-f]+|#\d+);/gi, (_, key) => {
			if (!key.startsWith("#")) return entities[key.toLowerCase()];
			const n = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
			return n <= 0x10ffff ? String.fromCodePoint(n) : "�";
		}).replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").trim();
}

function parseRow(html, role) {
	const cells = Object.fromEntries([...html.matchAll(/<td\b[^>]*\bclass="([\w-]+)"[^>]*>([\s\S]*?)<\/td>/gi)]
		.map(m => [m[1], m[2]]));
	const name = text(cells.skill?.match(/<strong\b[^>]*>([\s\S]*?)<\/strong>/i)?.[1] || "");
	const skill_icon = cells.skill?.match(/<img\b[^>]*\bsrc="(https:\/\/lds-img\.finalfantasyxiv\.com\/[\w./-]+)"/i)?.[1];
	const content = text(cells.content || "");
	if (!name || !skill_icon || !content) fail("Не удалось прочитать строку FFXIV Lodestone. Проверьте разметку таблицы.");
	const row = {name, skill_icon, content};
	for (const field of ["classification", "cast", "recast", "cost"]) {
		if (cells[field]) row[field] = text(cells[field]);
	}
	// На Lodestone единица стоимости указана в заголовке таблицы.
	if (tradeSections[role] && /^\d+$/.test(row.cost)) row.cost += role === "Craft" ? " CP" : " GP";
	if (cells.jobclass) {
		row.level = text(cells.jobclass).match(/\d+/)?.[0];
		row.owners = [...cells.jobclass.matchAll(/data-tooltip="([^"]+)"/g)].map(m => text(m[1])).join(", ");
	}
	if (cells.distant_range) {
		[row.range, row.radius] = text(cells.distant_range).split(/\n+/);
		row.shape = [...cells.distant_range.matchAll(/\bsrc="([^"]+)"/g)][1]?.[1];
	}
	return row;
}

// Идентификаторы строк повторяются в разных таблицах. Раздел выбираем по заголовку.
function parseGuide(html, slug, role) {
	const trade = tradeSections[role];
	const sections = trade || combatSections;
	const title = html.match(/<title>\s*(Job Guide|Crafting and Gathering Guide):\s*([^|]+)\|/i);
	const guide = trade ? "Crafting and Gathering Guide" : "Job Guide";
	if (title?.[1] !== guide || title[2].replace(/\s/g, "").toLowerCase() !== slug || !/<\/html>/i.test(html)) {
		fail("Сайт FFXIV Lodestone вернул неполную страницу или другую профессию.");
	}
	const tables = {};
	const source = html.replace(/<!--[\s\S]*?-->/g, "");
	let anchor = "";
	for (const match of source.matchAll(/\bid="anchor__?([\w-]+)"|<table\b[^>]*class="(job__table|guide-table)"[^>]*>([\s\S]*?)<\/table>/gi)) {
		if (match[1]) { anchor = match[1]; continue; }
		if (match[2] !== (trade ? "guide-table" : "job__table")) continue;
		const group = Object.hasOwn(sections, anchor) ? sections[anchor] : null;
		if (!group) {
			if (anchor === "pet_instruction") continue;
			fail("Неизвестный раздел FFXIV Lodestone «" + anchor + "». Автосверка остановлена.");
		}
		if (tables[group]) fail("Повторный раздел FFXIV Lodestone «" + group + "».");
		const body = match[3], rows = [];
		for (const [, attrs, cells] of body.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
			if (!/\bclass="skill"/.test(cells) && !/\bid="/.test(attrs)) continue;
			rows.push(parseRow(cells, role));
		}
		if (!rows.length || rows.length > 500 || rows.length !== (body.match(/<td\b[^>]*class="skill"/g) || []).length) {
			fail("Не удалось проверить все строки FFXIV Lodestone в разделе «" + group + "».");
		}
		tables[group] = rows;
	}
	if (!tables[sections.onlyaction] || !tables[sections.trait || sections.onlytrait]) fail("Основные таблицы FFXIV Lodestone не найдены.");
	return tables;
}

async function download(url) {
	try {
		const response = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(15000)});
		if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) fail("FFXIV Lodestone · HTTP " + response.status);
		const chunks = [];
		let size = 0;
		for await (const chunk of response.body) {
			size += chunk.length;
			if (size > 4000000) fail("Слишком большая страница FFXIV Lodestone.");
			chunks.push(chunk);
		}
		return Buffer.concat(chunks).toString("utf8");
	} catch (error) {
		if (error.status) throw error;
		fail("Не удалось загрузить FFXIV Lodestone. Проверьте подключение и повторите запрос.");
	}
}

const {localTables} = require("./site-data");

async function reviewRequest(req, sections) {
	if (req.headers.origin !== "http://" + req.headers.host || req.headers["content-type"] !== "application/json") {
		fail("Недопустимый источник или формат отметки", 403);
	}
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > 192 * 1024) fail("Описание слишком длинное", 413);
		chunks.push(chunk);
	}
	let payload;
	try { payload = JSON.parse(Buffer.concat(chunks).toString()); }
	catch { fail("Некорректная отметка", 400); }
	const {review, checked} = payload || {};
	const {group, name, level, local, remote} = review || {};
	if (typeof checked !== "boolean" || !Object.values(sections).includes(group) ||
		typeof name !== "string" || !name || typeof level !== "string" ||
		typeof local !== "string" || !local.trim() || local.length > 24000 || typeof remote !== "string") {
		fail("Проверьте раздел, умение и описания", 422);
	}
	return {checked, review: {group, name, level, local, remote}};
}

// Снимок и отметки могли быть перенесены вручную. Не подмешиваем данные другой профессии.
function parseCache(text, label) {
	try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
	catch { fail("Не удалось прочитать " + label + ". Проверьте JSON.", 409); }
}

function readSnapshot(text, address, sections, code) {
	if (text === undefined) return null;
	const label = "temp/SquareEnix/" + code + ".json";
	const data = parseCache(text, label);
	const tables = data?.tables;
	const validRow = row => row?.name && row.skill_icon && row.content && Object.values(row).every(v => typeof v === "string");
	if ((data?.url !== undefined && data.url !== address) || !tables?.[sections.onlyaction] ||
		!tables[sections.trait || sections.onlytrait] || Object.entries(tables).some(([group, rows]) =>
			!Object.values(sections).includes(group) || !Array.isArray(rows) || !rows.length || rows.length > 500 || !rows.every(validRow))) {
		fail("Снимок не соответствует профессии или повреждён. Проверьте " + label, 409);
	}
	return {...data, url: address};
}

function readReviewsFile(file, code) {
	const bytes = readFile(file);
	if (!bytes) return [];
	const label = "temp/SkillReviews/" + code + ".json";
	const rows = parseCache(bytes.toString("utf8"), label);
	if (!Array.isArray(rows) || rows.some(row =>
		["group", "name", "level", "local", "remote"].some(field => typeof row?.[field] !== "string"))) {
		fail("Проверьте отметки в " + label, 409);
	}
	return rows;
}

function guideHandler(root, storage, load = download) {
	const latest = new Map();
	const pending = new Map();
	// Параллельные обновления одной профессии используют одну загрузку.
	function refresh(address, slug, role) {
		if (!pending.has(address)) {
			const task = Promise.resolve(load(address)).then(html => ({
				snapshot: {url: address, time: new Date().toISOString(), tables: parseGuide(html, slug, role)},
				token: '"' + crypto.randomUUID() + '"',
			})).finally(() => pending.delete(address));
			pending.set(address, task);
		}
		return pending.get(address);
	}
	return async (req, res, url) => {
		const [, code, action] = url.match(/^\/__dev\/skills\/guide\/([A-Z]{3})(?:\/(local|refresh|review))?$/) || [];
		if (!code || req.headers["x-devtools"] !== "skills") fail("Недопустимый запрос", 403);
		const state = catalog(root, code);
		const job = state.jobs.find(entry => entry.code === code);
		const trade = tradeSections[job?.role];
		if (!job || (!job.tabs && !trade) || !/^[a-zA-Z]+$/.test(job.slug)) fail("Для этой профессии сверка пока недоступна.", 422);
		const slug = job.slug.toLowerCase();
		const guide = trade ? "crafting_gathering_guide" : "jobguide";
		const address = `https://eu.finalfantasyxiv.com/${guide}/${slug}/`;
		const baseline = () => path.join(directory(directory(storage, "temp", true), "SquareEnix", true), code + ".json");
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		if (req.method === "POST" && !action) {
			if (req.headers.origin !== "http://" + req.headers.host) fail("Недопустимый источник", 403);
			const item = latest.get(code);
			if (!item || req.headers["if-match"] !== item.token || item.snapshot.url !== address) {
				fail("Сверка устарела. Загрузите страницу FFXIV Lodestone ещё раз.", 409);
			}
			const file = baseline();
			if (readFile(file)?.toString() !== item.before) fail("Снимок обновлён в другом окне.", 409);
			replaceFile(file, Buffer.from(JSON.stringify(item.snapshot, null, 2)));
			latest.delete(code);
			return res.end("{}");
		}
		const decision = action === "review" && req.method === "POST" ? await reviewRequest(req, trade || combatSections) : null;
		if (!decision && (req.method !== "GET" || action === "review")) fail("Метод не поддерживается", 405);
		const local = localTables(root, state, job);
		const before = readFile(baseline())?.toString();
		const previous = readSnapshot(before, address, trade || combatSections, code);
		const reviewFile = path.join(directory(directory(storage, "temp", true), "SkillReviews", true), code + ".json");
		const readReviews = () => readReviewsFile(reviewFile, code);
		// Только явное обновление может обращаться к FFXIV Lodestone.
		if (action !== "refresh") {
			const item = latest.get(code);
			const cached = item && item.before === before && item.snapshot.url === address;
			const snapshot = cached ? item.snapshot : previous;
			const reviews = readReviews();
			if (decision) {
				const {review, checked} = decision;
				const rows = snapshot?.tables[review.group]?.filter(row =>
					row.name === review.name && (row.level || "") === review.level);
				if (rows?.length !== 1 || rows[0].content !== review.remote) {
					fail("Описание в снимке изменилось или пара неоднозначна. Откройте профессию заново.", 409);
				}
				const index = reviews.findIndex(entry => sameSkill(entry, review));
				if (!checked && (index < 0 || reviews[index].local !== review.local || reviews[index].remote !== review.remote)) {
					fail("Отметка уже изменилась в другом окне.", 409);
				}
				if (index >= 0) reviews.splice(index, 1);
				if (checked) reviews.push(review);
				replaceFile(reviewFile, Buffer.from(JSON.stringify(reviews, null, 2)));
				return res.end(JSON.stringify({reviews}));
			}
			return res.end(JSON.stringify({snapshot, local, reviews, previous: cached ? previous : null,
				token: cached ? item.token : null, saved: !cached}));
		}
		const fresh = await refresh(address, slug, job.role);
		if (readFile(baseline())?.toString() !== before) fail("Снимок обновлён в другом окне.", 409);
		const {snapshot} = fresh;
		// Исчезновение всей таблицы может означать смену разметки.
		// Не заменяем эталон таким ответом даже по запросу из старой вкладки.
		const missing = [...new Set([...Object.keys(local), ...Object.keys(previous?.tables || {})])].filter(group => !snapshot.tables[group]);
		const token = missing.length ? null : fresh.token;
		if (token) latest.set(code, {token, snapshot, before});
		else latest.delete(code);
		res.end(JSON.stringify({token, snapshot, previous, local, reviews: readReviews()}));
	};
}

module.exports = {guideHandler, parseGuide, localTables};
