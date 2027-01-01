"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const {catalog} = require("./jobs");
const {database, tablesFor} = require("./site-data");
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
	if (code === "BST") {
		const group = key.replace(/ \d+$/, "");
		return {Action: "Активное умение", "Familiar Release": "Tempered Release", TemperedRelease: "Borrow", "Duty Action": "Crucible", "Pet Action": "Команды"}[group] || group;
	}
	if (key.startsWith("PVP Skill ")) return key.startsWith("PVP Skill LB ") ? "PvP · LB" : "PvP";
	return "Ур." + item.level;
}

function buildIndex(root) {
	const {jobs} = catalog(root);
	const index = [];
	for (const job of jobs) {
		const {code, role, label, skills, pvp} = job;
		if (role === "Craft" || role === "Gathering") continue;
		const db = database(root, skills);
		const sections = tablesFor(job, db);
		const groups = code === "BLU" ? ["Action"] : code === "BST"
			? ["Action", "Trick", "Familiar Release", "TemperedRelease", "Duty Action", "Pet Action"]
			: ["PVE Skill", ...(pvp ? ["PVP Skill", "PVP Skill LB"] : [])];
		const entries = [];
		for (const key of Object.keys(db)) {
			const prefix = groups.find(name => key.startsWith(name + " "));
			if (!prefix) continue;
			if (!groups.some(name => key.startsWith(name + " ") && /^\d+$/.test(key.slice(name.length + 1))) ||
				!db[key]?.name || !db[key]?.skill_icon) fail(code + " · Проверьте " + key);
		}
		if (!sections[groups[0]]?.length || (pvp && !sections["PVP Skill"]?.length)) fail(code + " · Нет активных умений");
		for (const key of groups.flatMap(group => sections[group] || [])) {
			const item = db[key];
			const fields = ["name", "skill_icon"];
			if (key.startsWith("PVE Skill ")) fields.push("level");
			if (code === "BLU") fields.push("number");
			for (const field of fields) {
				const error = check(field, item[field]);
				if (error) fail([code, key, field, error].join(" · "));
			}
			entries.push({skill: item.name, level: searchLabel(code, key, item), icon: item.skill_icon, "db-skill": key});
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
