"use strict";

(() => {
	const $ = id => document.getElementById(id);
	let plan, showAll = false, busy = false;

	function node(tag, value, cls) {
		const item = document.createElement(tag);
		if (value != null) item.textContent = value;
		if (cls) item.className = cls;
		return item;
	}

	const skillGroups = new Map(), changeGroups = new Map();

	function updateToggle() {
		$("toggle-groups").textContent = $("rows").querySelector("details[open]") ? "Свернуть все" : "Развернуть все";
	}

	$("toggle-groups").onclick = () => {
		const open = !$("rows").querySelector("details[open]");
		for (const group of $("rows").querySelectorAll("details")) group.open = open;
	};

	function changeRow({key, before, after, from, to}) {
		const row = node("div", null, "row");
		row.append(node("code", key));
		const kind = !before ? "Добавлено" : !after ? "Удалено" : from !== to ? "Перенос" : "Изменено";
		row.append(node("span", kind, "kind"));
		for (const [item, pos, label] of [[before, from, "В каталоге"], [after, to, "После сборки"]]) {
			const box = node("div", null, "value");
			box.append(node("small", label, "hint"));
			if (!item) box.append("—");
			else {
				box.append(node("strong", item.skill));
				if (item.level) box.append(node("span", item.level, before?.level !== after?.level ? "highlight" : "hint"));
				if (from !== to) box.append(node("span", "№ " + pos, "hint"));
				if (item.icon && before?.icon !== after?.icon) box.append(node("code", item.icon));
			}
			row.append(box);
		}
		return row;
	}

	function skillRow(item) {
		const row = node("div", null, "row");
		row.append(node("code", item["db-skill"]), node("strong", item.skill), node("span", item.level, "hint"));
		return row;
	}

	// Поисковые строки готовим один раз на сборку. В скачиваемый JSON они не попадают.
	function groupRows(index, changes) {
		const groups = new Map();
		function add(code, name) {
			const group = {name, search: (code + " " + name).toLowerCase(), all: [], diff: []};
			groups.set(code, group);
			return group;
		}
		for (const {page_job: code, job, skills} of index) {
			const group = add(code, job);
			for (const item of skills) {
				group.all.push({item, search: [item["db-skill"], item.skill, item.level].join(" ").toLowerCase()});
			}
		}
		for (const item of changes) {
			// Удалённая профессия может уже отсутствовать в новой базе.
			const group = groups.get(item.code) || add(item.code, item.code);
			const search = [item.key, item.before?.skill, item.after?.skill, item.before?.level, item.after?.level];
			group.diff.push({item, search: search.join(" ").toLowerCase()});
		}
		return groups;
	}

	function draw() {
		if (!plan) return;
		$("all").setAttribute("aria-pressed", showAll);
		$("diff").setAttribute("aria-pressed", !showAll);
		const query = $("query").value.trim().toLowerCase();
		const states = showAll ? skillGroups : changeGroups;
		const render = showAll ? skillRow : changeRow;
		const list = document.createDocumentFragment();
		for (const [code, section] of plan.groups) {
			const {name, search} = section;
			const rows = showAll ? section.all : section.diff;
			const matches = !query || search.includes(query) ? rows : rows.filter(row => row.search.includes(query));
			if (!matches.length) continue;

			const group = node("details", null, "job-group");
			const heading = node("summary");
			heading.append(jobImage(code), node("strong", name));
			if (name !== code) heading.append(node("small", code));
			heading.append(node("span", matches.length, "count"));
			group.append(heading);
			// Свёрнутой профессии достаточно заголовка и счётчика.
			function fill() {
				if (!group.open || group.childElementCount > 1) return;
				const items = document.createDocumentFragment();
				for (const {item} of matches) items.append(render(item));
				group.append(items);
			}
			group.open = Boolean(query) || (states.get(code) ?? !showAll);
			fill();
			group.ontoggle = () => {
				if (!group.isConnected) return;
				if (!query) states.set(code, group.open);
				fill();
				updateToggle();
			};
			list.append(group);
		}
		$("toggle-groups").hidden = !list.childElementCount;
		if (!list.childElementCount) list.append(node("p", !showAll && !plan.changes.length ?
			"Каталог совпадает с базой." : "Совпадений нет.", "empty"));
		$("rows").classList.toggle("all", showAll);
		$("rows").replaceChildren(list);
		$("rows").scrollTop = 0;
		updateToggle();
	}

	async function request(save) {
		const res = await fetch("/__dev/search", save ? {
			method: "POST", headers: {"X-DevTools": "search", "If-Match": plan.token},
		} : {cache: "no-store"});
		if (!res.ok) throw Error(await res.text());
		return res.json();
	}

	async function run(action) {
		if (busy) return;
		const save = action === "save";
		if (save && !confirm("Обновить data/GlobalSearch.json в локальном CDN? Изменений: " + plan.changes.length +
			". Предыдущая версия останется в истории копий.")) return;
		busy = true;
		let saved = false;
		for (const id of ["check", "build", "save", "download"]) $(id).disabled = true;
		const status = $("status");
		status.classList.remove("error");
		status.textContent = save ? "Сохраняю…" : "Сверяю каталог…";
		try {
			if (save) {
				await request(true);
				saved = true;
				// Сервер уже сверил этот же индекс и версию каталога перед записью.
				plan = {index: plan.index, connected: true, changes: [], token: null};
			} else plan = await request(false);
			plan.groups = groupRows(plan.index, plan.changes);
			const total = plan.index.reduce((n, job) => n + job.skills.length, 0);
			$("summary").textContent = "Профессий · " + plan.index.length + "　 Умений · " + total;
			$("total").textContent = plan.changes.length;
			$("history").hidden = !plan.connected;
			$("diff").hidden = !plan.connected;
			$("report").hidden = false;
			$("query").value = "";
			showAll = action === "build" || !plan.connected;
			status.textContent = !plan.connected ? "Локальный каталог недоступен. Можно скачать JSON." :
				saved ? "Сохранено в CDN · Копия создана" :
				showAll ? "Предпросмотр готов · Файл на диске не изменён" : "Сверка завершена";
			draw();
		} catch (error) {
			plan = null;
			$("report").hidden = true;
			status.textContent = (saved ? "Файл сохранён. " : "") + error.message;
			status.classList.add("error");
		} finally {
			busy = false;
			$("check").disabled = $("build").disabled = false;
			$("download").disabled = !plan;
			$("save").disabled = !plan?.connected || !plan.changes.length;
		}
	}

	$("query").oninput = draw;
	$("all").onclick = () => { showAll = true; draw(); };
	$("diff").onclick = () => { showAll = false; draw(); };
	for (const id of ["check", "build", "save"]) $(id).onclick = () => run(id);
	$("download").onclick = () => {
		const link = node("a");
		link.download = "GlobalSearch.json";
		link.href = URL.createObjectURL(new Blob([JSON.stringify(plan.index, null, "\t") + "\n"], {type: "application/json"}));
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	};
	run("check");
})();
