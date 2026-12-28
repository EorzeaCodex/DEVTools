"use strict";

const roles = {
	Tank: "Tank", Healer: "Healer", MeleeDPS: "Melee DPS", PhysicalDPS: "Physical Ranged DPS",
	MagicalDPS: "Magical Ranged DPS", LimitedJob: "Limited Job", Craft: "Crafting", Gathering: "Gathering",
};
const peaceful = role => ["Craft", "Gathering"].includes(role);
const escape = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const decode = s => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const desc = /(<div class="job_header_text">\s*<p>)([\s\S]*?)(<\/p>)/;
const quests = /<div class="job_header_quest">([\s\S]*?)<\/div>/;
const count = i => String(i).padStart(2, "0");
const feature = kind => '<div class="job_content_wrapper" id="anchor_' + (kind === "combo" ? "pve_combo" : "hud") + '" data-' + kind + '></div>';

function details(page) {
	const text = page.match(desc)?.[2];
	const links = [...(page.match(quests)?.[1] || "").matchAll(/href="([^"]*)"/g)];
	const hasPve = /<li class="job_tab--pve[^"]*" data-(?:disabled-)?tab="pve"/.test(page);
	const hasPvp = /<li class="job_tab--pvp[^"]*" data-(?:disabled-)?tab="pvp"/.test(page);
	const tabs = hasPve || hasPvp;
	return {
		description: decode((text || "").trim().replace(/\s+/g, " ").replace(/ *<br\s*\/?> */g, "\n")),
		links: links.length ? links.map(match => decode(match[1])) : [""], tabs, hasPve, hasPvp,
		pve: (!tabs || hasPve) && !page.includes('data-disabled-tab="pve"'), pvp: hasPvp && !page.includes('data-disabled-tab="pvp"'),
	};
}

function editPage(page, old, job) {
	if (old.label !== job.label) {
		page = page.replace(/<head>[\s\S]*?<\/head>/, head => head.replace(/<title>[^<]+|<meta property="og:(?:title|description)"[^>]*>/g,
			tag => tag.replaceAll(old.label, job.label)));
		page = page.replace(/(<h1 class="job_header_nome">\s*)<strong>[^<]*<\/strong>/, "$1<strong>" + job.label + "</strong>");
	}
	if (old.description !== job.description) {
		if (!desc.test(page)) throw Error("Не найдено описание профессии");
		page = page.replace(desc, (_, start, text, end) => start + escape(job.description).replaceAll("\n", "<br />") + end);
	}
	if (old.links.join("\n") !== job.links.join("\n")) {
		let i = 0;
		page = page.replace(quests, html => {
			if (!old.links[0]) return '<div class="job_header_quest"><a class="job_db eorzeadb_link" href="' + escape(job.links[0]) + '"><span>Стартовое задание профессии</span></a></div>';
			return html.replace(/href="[^"]*"/g, () => 'href="' + escape(job.links[i++]) + '"');
		});
	}
	if (old.tabs && (old.pve !== job.pve || old.pvp !== job.pvp)) {
		const active = job.pve ? "pve" : "pvp";
		page = page.replace(/<(li|div) class="(job_tab--|job_skill_db-)(pve|pvp)[^"]*" data-(?:disabled-)?tab="\3"[^>]*>/g,
			(_, tag, base, mode) => {
				const type = tag === "li" ? "trigger" : "content";
				const attrs = job[mode] ? ' data-tab="' + mode + '"' : ' data-disabled-tab="' + mode + '" hidden style="display:none"';
				return "<" + tag + ' class="' + base + mode + (job[mode] ? " js-tab-" + type : "") + (mode === active ? " active" : "") + '"' + attrs + ">";
			});
	}
	for (const kind of ["combo", "hud"]) {
		if (old[kind] === job[kind]) continue;
		const node = feature(kind);
		if (!job[kind]) {
			if (!page.includes(node)) throw Error("Не найден контейнер " + kind);
			page = page.replace(node, "");
		} else {
			const end = /(\s*<\/div>\s*<!-- (?:PVP|END JOB MODES) -->)/;
			if (!end.test(page)) throw Error("Не найден конец раздела PvE");
			page = page.replace(end, "\n\t\t\t\t\t" + node + "$1");
			const script = "Core" + (kind === "combo" ? "Combo" : "HUD") + ".js";
			if (!page.includes(script)) page = page.replace("</body>", '<script defer src="/Assets/js/Core/' + script + '"></script>\n\t</body>');
		}
	}
	return page;
}

function section(title, anchor, headers, rows) {
	const head = headers.map(s => "<th><p><span>" + s + "</span></p></th>").join("");
	return '<div class="job_content_wrapper">\n\t\t\t\t\t<h3 class="job_sub_title" id="' + anchor + '">' + title + '</h3>\n' +
		'\t\t\t\t\t<table class="job_table"><thead><tr class="job_thead">' + head + '</tr></thead>\n' +
		'\t\t\t\t\t\t<tbody class="job_tbody">\n' + rows.join("\n") + '\n\t\t\t\t\t\t</tbody>\n\t\t\t\t\t</table>\n\t\t\t\t</div>';
}

function newPage(base, job, icon) {
	const {code, role, label} = job;
	const craft = peaceful(role);
	const css = {Tank: "tank", Healer: "healer", Craft: "craft", Gathering: "gathering"}[role] || "dps";
	const mp = ["Tank", "Healer", "MagicalDPS"].includes(role);
	const skills = {};
	function actions(pvp, n) {
		const prefix = craft ? "Action" : pvp ? "PVP Skill" : "PVE Skill";
		const attr = craft ? (role === "Craft" ? "db-skill-craft" : "db-skill-gathering") : pvp ? "db-skill-pvp" : "db-skill";
		const headers = ["Название умения"];
		if (!pvp) headers.push("Уровень получения");
		if (!craft) headers.push("Тип", "Применение", "Восстановление");
		if (craft || (!pvp && mp)) headers.push("Стоимость " + (craft ? role === "Craft" ? "CP" : "GP" : "MP"));
		if (!craft) headers.push("Дальность / радиус");
		headers.push("Эффект");
		const rows = [];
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
			rows.push('\t\t\t\t\t\t\t<tr id="' + (pvp ? "pvp" : "pve") + '_action_' + count(i) + '" ' + attr + '="' + key + '"></tr>');
		}
		return section("Активные умения", pvp ? "anchor_pvp_onlyaction" : "anchor_onlyaction", headers, rows);
	}
	const tabs = [], content = [];
	for (const mode of ["pve", "pvp"]) {
		if (!job[mode]) continue;
		const active = tabs.length ? "" : " active";
		tabs.push('<li class="job_tab--' + mode + ' js-tab-trigger' + active + '" data-tab="' + mode + '"><img src="/Assets/images/main/' + mode.toUpperCase() + 'Action.png" /></li>');
		const items = [actions(mode === "pvp", job[mode + "Count"])];
		if (mode === "pve") for (const kind of ["combo", "hud"]) if (job[kind]) items.push(feature(kind));
		content.push('<!-- ' + mode.toUpperCase() + ' -->\n\t\t\t\t<div class="job_skill_db-' + mode + ' js-tab-content' + active + '" data-tab="' + mode + '">\n\t\t\t\t\t' + items.join("\n\t\t\t\t\t") + '\n\t\t\t\t</div>');
	}
	const head = base.slice(0, base.indexOf('<div class="jobguide job_tank">')).replaceAll("Paladin", label).replaceAll("PLD", code).replace("/Assets/images/DoWDoM/Job/" + code + ".png", icon);
	const footer = base.slice(base.indexOf('<div class="footer_info">'));
	if (!head.includes('body id="' + code + '"') || !footer.includes("CoreDB.js")) throw Error("Изменился шаблон страницы PLD");
	const quest = job.links[0] ? '<a class="job_db eorzeadb_link" href="' + escape(job.links[0]) + '"><span>Стартовое задание профессии</span></a>' : "";
	const page = head + '<div class="jobguide job_' + css + '">\n' +
		'\t\t\t<div class="jobguide_menu_wrapper" data-menu-type="' + (craft ? "MenuDoHDoL" : "MenuDoWDoM") + '"></div>\n' +
		'\t\t\t<header class="job_header job_' + code.toLowerCase() + '">\n' +
		'\t\t\t\t<div class="job_menu"><div class="nav_floating_icon fixed"></div><div class="nav_floating_list fixed"><div class="nav_floating_list_wrapper"></div></div></div>\n' +
		'\t\t\t\t<div class="job_header_inner">\n' +
		'\t\t\t\t\t<a class="job_header_guide_top" href="/' + (craft ? "CraftingGatheringGuide" : "JobGuide") + '"><span>На главную</span></a>\n' +
		'\t\t\t\t\t<h1 class="job_header_nome"><strong>' + label + '</strong><span class="job_header_role">' + roles[role] + '</span></h1>\n' +
		'\t\t\t\t\t<div class="job_header_text"><p>' + escape(job.description).replaceAll("\n", "<br />") + '</p></div>\n' +
		'\t\t\t\t\t<div class="job_header_quest">' + quest + '</div>\n\t\t\t\t</div>\n\t\t\t</header>\n' +
		'\t\t\t<div class="job_skill_list">\n\t\t\t\t<ul class="job_tab clearfix">' + tabs.join("") + '</ul>\n\t\t\t\t' +
		content.join("\n\t\t\t\t") + '\n\t\t\t\t<!-- END JOB MODES -->\n\t\t\t</div>\n\t\t</div>\n\t\t' + footer;
	return {page, skills};
}

module.exports = {roles, peaceful, details, editPage, newPage};
