"use strict";

function jobOptions() {
	return Object.entries(JOBS).map(([code, job]) => ({...job, code}));
}

function jobName(job) {
	return job.label || job.name.replace(/([a-z])([A-Z])/g, "$1 $2");
}

// В редакторе иконки могут загружаться с локального сервера.
// В буфер обмена и базу должны попадать адреса, пригодные для публикации.
function publicIconUrl(icon) {
	const url = getIconUrl(icon);
	const {CDN, PUBLIC_CDN} = CONFIG.SITE;
	if (!PUBLIC_CDN || !url.startsWith(CDN + "/")) return url;
	return PUBLIC_CDN.replace(/\/+$/, "") + url.slice(CDN.length);
}

// JobSkills выбирает палитру по классу непосредственного потомка body.
function previewPalette(code) {
	const desk = document.querySelector("body > .desk");
	const role = JOBS[code]?.role;
	desk.classList.toggle("job_tank", role === "Tank" || code === "BLU");
	desk.classList.toggle("job_healer", role === "Healer");
	desk.classList.toggle("job_bst_color", code === "BST");
	desk.classList.toggle("job_dps", Boolean(role?.endsWith("DPS")));
	desk.classList.toggle("job-limited", role === "LimitedJob");
	desk.classList.toggle("job_craft", role === "Craft");
	desk.classList.toggle("job_gathering", role === "Gathering");
	desk.classList.toggle("job-trade", role === "Craft" || role === "Gathering");
}

function jobImage(code) {
	const icon = new Image(30, 30);
	icon.alt = "";
	icon.onerror = () => {
		icon.onerror = null;
		icon.src = "/Assets/images/icon/icon-32x32.png";
	};
	icon.src = "/Assets/images/DoWDoM/Job/" + code + ".png";
	return icon;
}

// На главной открываем страницы сайта, в редакторах выбираем запись на месте.
function createJobDirectory({list, query, total, empty, onSelect, entries = jobOptions()}) {
	const labels = {
		Tank: "Tank", Healer: "Healer", MeleeDPS: "Melee DPS",
		PhysicalDPS: "Physical Ranged DPS", MagicalDPS: "Magical Ranged DPS",
		LimitedJob: "Limited Job", Craft: "Crafters", Gathering: "Gatherers",
		Classes: "Classes", Pages: "Страницы и данные", Other: "Другие",
	};
	const normalize = text => text.toLowerCase().replace(/\s/g, "");
	const groups = new Map(), items = new Map();
	list.replaceChildren();
	for (const job of entries) {
		const {code, value = code, role = "Other"} = job;
		const heading = labels[role] || role;
		if (!groups.has(role)) {
			const section = document.createElement("section");
			section.className = "role " + role;
			const title = document.createElement("h3");
			title.lang = ["Pages", "Other"].includes(role) ? "ru" : "en";
			title.textContent = heading;
			const tiles = document.createElement("div");
			section.append(title, tiles);
			list.append(section);
			groups.set(role, {section, tiles});
		}
		const group = groups.get(role);
		const tile = document.createElement(onSelect ? "button" : "a");
		const name = jobName(job);
		tile.title = name;
		tile.setAttribute("aria-label", code ? code + " · " + name : name);
		if (onSelect) {
			tile.type = "button";
			tile.value = value;
			tile.onclick = () => onSelect(value);
		} else {
			tile.href = "/Page/" + code;
			tile.target = "_blank";
			tile.rel = "noopener";
		}
		if (code) tile.append(jobImage(code), code);
		else {
			tile.className = "job-text";
			tile.textContent = name;
		}
		group.tiles.append(tile);
		items.set(value, {tile, name, group, search: normalize([heading, code, name, value].join(" "))});
	}

	function filter() {
		const term = normalize(query.value);
		for (const {section} of groups.values()) section.hidden = true;
		let count = 0;
		for (const {tile, group, search} of items.values()) {
			tile.hidden = !search.includes(term);
			if (tile.hidden) continue;
			group.section.hidden = false;
			count++;
		}
		total.textContent = count;
		empty.hidden = count > 0;
	}
	query.oninput = filter;
	filter();
	return items;
}
