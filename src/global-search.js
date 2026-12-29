"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const {catalog, read} = require("./jobs");
const {directory, read: readFile, replaceFile} = require("./backups");
const {check} = require("../public/SkillEditor/model");

const digest = text => crypto.createHash("sha256").update(text).digest("hex");
function fail(message, status = 422) {
	throw Object.assign(Error(message), {status});
}

function parse(text, file) {
	try { return JSON.parse(text.replace(/^\uFEFF/, "")); }
	catch { fail("Некорректный JSON в " + file); }
}

// Поле level остаётся подписью для каталога иконок и старой версии поиска.
function searchLabel(code, key, item) {
	if (code === "BLU") {
		if (!/^\d+$/.test(item.number)) fail(code + " · Неверный номер " + key);
		return "№ " + Number(item.number);
	}
	if (code === "BST") return key.startsWith("TemperedRelease ") ? "Tempered Release" : "Активное умение";
	if (key.startsWith("PVP Skill ")) return key.startsWith("PVP Skill LB ") ? "PvP · LB" : "PvP";
	return "Ур." + item.level;
}

function buildIndex(root) {
	const {jobs, records} = catalog(root);
	const index = [];
	for (const {code, role, label, skills, pve, pvp} of jobs) {
		const sections = new Map();
		if (code === "BLU" || code === "BST") {
			sections.set("db-skill-limited", code === "BST" ? /^(Action|TemperedRelease) / : /^Action /);
		} else if (["Tank", "Healer", "MeleeDPS", "PhysicalDPS", "MagicalDPS"].includes(role)) {
			if (pve) sections.set("db-skill", /^PVE Skill /);
			if (pvp) sections.set("db-skill-pvp", /^PVP Skill (LB )?/);
		}
		if (!sections.size) continue;
		const db = parse(read(root, skills), skills);
		const page = records.get(code).page.replace(/<!--[\s\S]*?-->/g, "");
		const rows = page.matchAll(/<tr\b[^>]*?\s(db-skill(?:-limited|-pvp)?)\s*=\s*(["'])([^"']+)\2/gi);
		const seen = new Set(), entries = [];
		for (const [, attr, , key] of rows) {
			// Карты AST имеют атрибут db-skill-pvp, но находятся в PvE.
			const section = sections.get(attr);
			if (!section?.test(key)) continue;
			if (!/^\d+$/.test(key.replace(section, ""))) fail(code + " · Неверный ключ " + key);
			const item = db?.[key];
			if (!item) fail(code + " · Не найдено умение " + key);
			if (seen.has(key)) fail(code + " · Повторяется " + key);
			seen.add(key);
			const fields = ["name", "skill_icon"];
			if (key.startsWith("PVE Skill ")) fields.push("level");
			if (code === "BLU") fields.push("number");
			for (const field of fields) {
				const error = check(field, item[field]);
				if (error) fail([code, key, field, error].join(" · "));
			}
			entries.push({skill: item.name, level: searchLabel(code, key, item), icon: item.skill_icon, "db-skill": key});
		}
		for (const [attr, pattern] of sections) {
			if (!entries.some(entry => pattern.test(entry["db-skill"]))) fail(code + " · Не найдены строки " + attr);
		}
		index.push({page_job: code, job: label, skills: entries});
	}
	if (!index.length) fail("Нет умений для поиска");
	return index;
}

function unique(rows, key, context) {
	if (!Array.isArray(rows)) fail("Неверный формат каталога · " + context);
	const map = new Map();
	rows.forEach((row, i) => {
		const id = row?.[key];
		if (typeof id !== "string" || !id || map.has(id)) fail("Проверьте " + key + " · " + context);
		map.set(id, {row, position: i + 1});
	});
	return map;
}

function compare(before, after) {
	const changes = [];
	const old = unique(before, "page_job", "GlobalSearch.json");
	const next = unique(after, "page_job", "DB");
	for (const code of new Set([...next.keys(), ...old.keys()])) {
		const a = old.get(code), b = next.get(code);
		if (a && b && (a.row.job !== b.row.job || a.position !== b.position)) {
			changes.push({code, key: "Профессия", from: a.position, to: b.position,
				before: {skill: a.row.job}, after: {skill: b.row.job}});
		}
		const prev = unique(a ? a.row.skills : [], "db-skill", code);
		const current = unique(b ? b.row.skills : [], "db-skill", code);
		for (const key of new Set([...current.keys(), ...prev.keys()])) {
			const x = prev.get(key), y = current.get(key);
			if (x && y && x.position === y.position &&
				["skill", "level", "icon"].every(field => x.row[field] === y.row[field])) continue;
			changes.push({code, key, from: x?.position, to: y?.position, before: x?.row, after: y?.row});
		}
	}
	return changes;
}

function searchHandler(root, cdn, backups) {
	return (req, res) => {
		const save = req.method === "POST";
		if (req.method !== "GET" && (!save || req.headers.origin !== "http://" + req.headers.host ||
			req.headers["x-devtools"] !== "search")) fail("Запрос отклонён", 403);
		const index = buildIndex(root);
		const file = cdn && path.join(directory(cdn, "data"), "GlobalSearch.json");
		const bytes = file && readFile(file);
		const source = bytes?.toString("utf8") || "";
		const before = bytes ? parse(source, "GlobalSearch.json") : [];
		const changes = compare(before, index);
		const json = (source.startsWith("\uFEFF") ? "\uFEFF" : "") +
			(JSON.stringify(index, null, "\t") + "\n").replaceAll("\n", source.includes("\r\n") ? "\r\n" : "\n");
		const token = '"' + digest(JSON.stringify([cdn, source, json])) + '"';
		res.setHeader("Content-Type", "application/json; charset=utf-8");
		if (!save) return res.end(JSON.stringify({index, changes, token, connected: !!bytes}));
		if (!bytes) fail("Локальный каталог не подключён", 409);
		if (req.headers["if-match"] !== token) fail("Данные изменились. Пересоберите поиск и проверьте отличия.", 409);
		if (!changes.length) fail("Каталог уже обновлён", 409);
		const backup = backups.snapshot(["data/GlobalSearch.json"], "search");
		if (backup.files[0].hash !== digest(bytes) || !readFile(file)?.equals(bytes)) fail("Каталог изменился во время сохранения", 409);
		replaceFile(file, json);
		res.end(JSON.stringify({backup: backup.id}));
	};
}

module.exports = {searchHandler, buildIndex, compare};
