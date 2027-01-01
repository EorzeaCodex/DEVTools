"use strict";

const {read} = require("./jobs");
const {keys, section} = require("../public/SkillEditor/order");

const database = (root, path) => JSON.parse(read(root, path).replace(/^\uFEFF/, ""));

// Читаем только словарь ролей, не выполняя JavaScript сайта на сервере.
function roleConfig(core) {
	const text = core.match(/^const roleSkills = (\{[\s\S]*?^\});/m)?.[1];
	if (!text) throw Error("В core.js не найден roleSkills");
	return JSON.parse(text.replace(/^\s*\/\/[^\n]*/gm, "").replace(/(\w+):/g, '"$1":').replace(/,\s*}/g, "}"));
}

function roleKeys(job, db, roles) {
	if (!job.roleActions) return [];
	const {icon = job.role, pve = [], pvp} = roles[job.code === "BLU" ? "MagicalDPS" : job.role];
	const matches = key => [db[key].job_class_01, db[key].job_class_02, db[key].job_class_03].includes(icon);
	const all = Object.keys(db);
	const actions = all.filter(key => /^Role Action \d+$/.test(key) && matches(key))
		.sort((a, b) => Number(db[a].level) - Number(db[b].level));
	const result = [...pve.filter(key => actions.includes(key)), ...actions.filter(key => !pve.includes(key))];
	if (job.code === "BLU") return result;
	result.push(...all.filter(key => job.role === "PhysicalDPS" ? key.startsWith("RT ") && matches(key)
		: key === "RT " + job.role || key.startsWith("RT " + job.role + " ")));
	if (job.pvp) result.push(...all.filter(key => /^PVP Actions \d+$/.test(key)), ...pvp.filter(key => db[key]));
	return result;
}

function rolePages(root, {jobs, core}, db = database(root, "DB/Skills/RoleActions.json")) {
	const roles = roleConfig(core);
	return Object.fromEntries(jobs.map(job => [job.code, roleKeys(job, db, roles)]));
}

// Сверка и поиск используют те же разделы и порядок ключей, что и карточки.
function tablesFor(job, db, shared = []) {
	const result = Object.create(null);
	for (const key of [...keys(db), ...shared]) {
		if (!job.pvp && key.startsWith("PVP ")) continue;
		const group = key.startsWith("RT ") ? "Role Traits" : section(key);
		(result[group] ??= []).push(key);
	}
	if (job.code === "BLU") result.Action?.sort((a, b) => db[a].number - db[b].number);
	return result;
}

function localTables(root, state, job) {
	const shared = job.roleActions ? rolePages(root, state)[job.code] : [];
	return tablesFor(job, database(root, job.skills), shared);
}

module.exports = {roleConfig, database, tablesFor, rolePages, localTables};
