"use strict";

const roles = {
	Tank: "Tank", Healer: "Healer", MeleeDPS: "Melee DPS", PhysicalDPS: "Physical Ranged DPS",
	MagicalDPS: "Magical Ranged DPS", LimitedJob: "Limited Job", Craft: "Crafting", Gathering: "Gathering",
};
const peaceful = role => ["Craft", "Gathering"].includes(role);
const escape = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const decode = s => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const desc = /(<div class="job-story"[^>]*>)([\s\S]*?)(<\/div>)/;
const quests = /(<div class="job-quests">)([\s\S]*?)(<\/div>)/;
const count = i => String(i).padStart(2, "0");
const features = {combo: ["anchor_pve_combo", "Комбо", "combo"], hud: ["anchor_hud", "Шкала профессии", "gauge"]};

function details(page) {
	const text = page.match(desc)?.[2];
	if (text == null || !page.includes("data-skill-cards")) throw Error("Неизвестный шаблон профессии");
	const links = [...(page.match(quests)?.[2] || "").matchAll(/href="([^"]*)"/g)];
	const modes = new Map([...page.matchAll(/<button\b[^>]*data-mode="(pve|pvp)"[^>]*>/g)]
		.map(([tag, mode]) => [mode, !tag.includes(" hidden")]));
	return {
		description: [...text.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(m => decode(m[1])).join("\n"),
		links: links.length ? links.map(match => decode(match[1])) : [""],
		tabs: modes.size > 0, hasPve: modes.has("pve"), hasPvp: modes.has("pvp"),
		pve: !modes.size || !!modes.get("pve"), pvp: !!modes.get("pvp"),
	};
}

function story(value) {
	return value.split(/\r?\n/).map(line => "<p>" + escape(line) + "</p>").join("\n\t\t\t\t\t\t\t");
}

function quest(url) {
	return url ? '<a class="eorzeadb_link" href="' + escape(url) + '" target="_blank" rel="noopener">' +
		'<img src="/Assets/images/main/quest.png" width="26" height="26" alt="" /><span>Стартовое задание профессии</span></a>' : "";
}

function editPage(page, old, job) {
	if (old.label !== job.label) {
		page = page.replace(/<title>[^<]+|<meta property="og:(?:title|description)"[^>]*>|<h1 class="job-heading[^"]*">[\s\S]*?<\/h1>/g,
			tag => tag.replaceAll(old.label, job.label));
	}
	if (old.description !== job.description) {
		page = page.replace(desc, (_, start, text, end) => start + "\n\t\t\t\t\t\t\t" + story(job.description) + "\n\t\t\t\t\t\t" + end);
	}
	if (old.links.join("\n") !== job.links.join("\n")) {
		if (!quests.test(page)) throw Error("Не найден блок заданий");
		let i = 0;
		page = page.replace(quests, (_, start, body, end) => start + (old.links[0]
			? body.replace(/href="[^"]*"/g, () => 'href="' + escape(job.links[i++]) + '"')
			: quest(job.links[0])) + end);
	}
	if (old.pvp !== job.pvp) {
		page = page.replace(/<button\b[^>]*data-mode="pvp"[^>]*>/, tag =>
			tag.replace(/ hidden disabled(?: style="display:none")?/, "").replace(/>$/, job.pvp ? ">" : ' hidden disabled style="display:none">'));
	}
	for (const [kind, [id, label, css]] of Object.entries(features)) {
		if (old[kind] === job[kind]) continue;
		const node = '<section class="wrap ' + css + '-panel" id="' + id + '"></section>';
		const link = '<a href="#' + id + '">' + (kind === "combo" && job.code === "MNK" ? "Формы" : label) + '</a>';
		if (job[kind]) {
			if (!page.includes('class="pve-guide"')) throw Error("Нет раздела PvE");
			page = page.replace(/(<div class="pve-guide">)([\s\S]*?)(<\/div>)/, (_, a, content, b) =>
				a + (kind === "combo" ? "\n\t\t\t\t" + node + content : content.trimEnd() + "\n\t\t\t\t" + node + "\n\t\t\t") + b);
			const before = kind === "combo" && page.includes('<a href="#anchor_hud">') ? '<a href="#anchor_hud">' : '<button type="button" id="floatingSearchBtn"';
			if (!page.includes(before)) throw Error("Не найдено меню профессии");
			page = page.replace(before, link + "\n\t\t\t\t\t" + before);
		} else {
			if (!page.includes(node) || !page.includes(link)) throw Error("Не найден раздел " + kind);
			page = page.replace(node, "").replace(link, "");
		}
	}
	return page;
}

function newActions({code, role}, icon, pvp, n) {
	const craft = peaceful(role);
	const mp = ["Tank", "Healer", "MagicalDPS"].includes(role);
	const skills = {};
	const prefix = craft ? "Action" : pvp ? "PVP Skill" : "PVE Skill";
	for (let i = 1; i <= n; i++) {
		const key = prefix + " " + count(i);
		const skill = {name: "Умение " + count(i), skill_icon: icon};
		if (!craft && !pvp) {
			if (icon.endsWith("/" + code + ".png")) skill.job_icon = code;
			else skill.job_class_01 = {PhysicalDPS: "PhysicalRangedDPS", MagicalDPS: "MagicalRangedDPS", LimitedJob: "MeleeDPS"}[role] || role;
		}
		if (!pvp) skill.level = "1";
		if (!craft) Object.assign(skill, {classification: "Способность", cast: "Мгновенная", recast: "—"});
		if (craft || (mp && !pvp)) skill.cost = "-";
		if (!craft) Object.assign(skill, {range: "0y", radius_img: "R1", radius: "0y"});
		skill.content = "Описание умения";
		skills[key] = skill;
	}
	return skills;
}

function newPage(base, job, icon) {
	const {code, role, label} = job;
	const craft = peaceful(role);
	const css = {Tank: "tank", Healer: "healer", Craft: "craft job-trade", Gathering: "gathering job-trade"}[role] || "dps";
	const skills = newActions(job, icon, false, job.pveCount);
	if (job.pvp) Object.assign(skills, newActions(job, icon, true, job.pvpCount));
	// Берём актуальную оболочку, включая версии скриптов и кнопки навигации.
	const original = {...details(base), label: "Paladin", combo: base.includes('id="anchor_pve_combo"'), hud: base.includes('id="anchor_hud"')};
	let page = editPage(base, original, {...job, links: original.links, description: original.description})
		.replaceAll("PLD", code).replace('job_tank"', 'job_' + css + '"')
		.replace("/Assets/images/DoWDoM/Job/" + code + ".png", icon)
		.replace(/<img [^>]*JobHaider[^>]+>/, () => "<strong>" + label + "</strong>")
		.replace(desc, (_, a, body, b) => a + story(job.description) + b)
		.replace(quests, (_, a, body, b) => a + quest(job.links[0]) + b);
	const badge = {PhysicalDPS: "PhysicalRangedDPS", MagicalDPS: "MagicalRangedDPS", Gathering: "Gatherer"}[role] || role;
	const title = {Craft: "Disciples of the Hand", Gathering: "Disciples of the Land"}[role] || roles[role];
	page = page.replace("/main/Tank.png", "/main/" + badge + ".png").replace("/>Tank</span>", "/>" + title + "</span>");
	if (craft) {
		page = page.replace("MenuDoWDoM", "MenuDoHDoL").replace('href="/JobGuide"', 'href="/CraftingGatheringGuide"')
			.replace(/(<div class="modes"[^>]*>)[\s\S]*?<\/div>/, '$1<button type="button" aria-pressed="true" data-mode="skill">Умения</button></div>')
			.replace(/<p class="section-update" db-value="PVE Update"><\/p>[\s\S]*?db-value="PVP Update" hidden><\/p>/,
				'<p class="section-update" db-value="' + role + ' Update"></p>');
	}
	return {page, skills};
}

module.exports = {roles, peaceful, details, editPage, newPage, newActions};
