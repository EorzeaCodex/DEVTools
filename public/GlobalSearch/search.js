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

	function draw() {
		if (!plan) return;
		$("all").setAttribute("aria-pressed", showAll);
		$("diff").setAttribute("aria-pressed", !showAll);
		const query = $("query").value.trim().toLowerCase();
		const names = new Map(plan.index.map(job => [job.page_job, job.job]));
		const rows = showAll ? plan.index.flatMap(job => job.skills.map((after, i) =>
			({code: job.page_job, key: after["db-skill"], after, to: i + 1}))) : plan.changes;
		const list = document.createDocumentFragment();
		for (const {code, key, before, after, from, to} of rows) {
			if (![code, key, names.get(code), before?.skill, after?.skill].join(" ").toLowerCase().includes(query)) continue;
			const row = node("div", null, "row");
			const job = node("div", null, "job");
			job.append(jobImage(code), node("strong", code), node("code", key));
			row.append(job);
			if (showAll) {
				row.append(node("strong", after.skill), node("span", after.level, "hint"));
			} else {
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
			}
			list.append(row);
		}
		if (!list.childElementCount) list.append(node("p", rows.length ? "Совпадений нет." : "Каталог совпадает с базой.", "empty"));
		$("rows").classList.toggle("all", showAll);
		$("rows").replaceChildren(list);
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
			}
			plan = await request(false);
			const total = plan.index.reduce((n, job) => n + job.skills.length, 0);
			$("summary").textContent = "Профессий · " + plan.index.length + "　 Умений PvE · " + total;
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
	window.addEventListener("devtools:before-reload", event => { if (busy) event.preventDefault(); });
	run("check");
})();
