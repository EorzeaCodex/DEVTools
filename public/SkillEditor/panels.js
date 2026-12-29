"use strict";

(() => {
	const $ = id => document.getElementById(id);
	const job = $("job"), panel = $("role-panel");
	// Второй экземпляр той же формы. Отдельные id, радиокнопки, история и ETag.
	for (const id of ["workspace", "picker", "review"]) {
		const copy = $(id).cloneNode(true);
		if (id === "workspace") {
			copy.querySelector("#ordering").remove();
			copy.querySelector("#add-skill").remove();
		}
		for (const node of [copy, ...copy.querySelectorAll("[id]")]) node.id = "role-" + node.id;
		panel.append(copy);
	}

	const main = createSkillEditor();
	const roles = createSkillEditor("role-");
	const editors = [main, roles];
	const selectGuide = createGuideComparison(main, roles);
	let current = "", loading = false;
	const setJob = createJobPicker(job, changeJob, {
		special: {value: "roles", label: "Общие и ролевые умения"},
	});

	async function openRoles(code) {
		roles.clear();
		panel.hidden = $("role-jump").hidden = true;
		if (!JOBS[code]?.roleActions) return;
		try {
			const response = await fetch("/__dev/skills/roles", {cache: "no-store"});
			if (!response.ok) throw Error("Не удалось получить список умений. Перезапусти DEVTools через Start.cmd.");
			const pages = await response.json();
			const keys = pages[code];
			if (!keys?.length) return;
			const usage = new Map(keys.map(k => [k, Object.keys(pages).filter(id => pages[id].includes(k))]));
			$("role-code").textContent = code;
			panel.hidden = $("role-jump").hidden = false;
			await roles.open("roles", {code, keys, usage});
		} catch (error) {
			panel.hidden = false;
			$("role-code").textContent = code;
			$("role-status").dataset.state = "error";
			$("role-status").textContent = error.message;
		}
	}

	async function changeJob(id) {
		if (id === current || loading || editors.some(editor => editor.busy) ||
			(editors.some(editor => editor.dirty) && !confirm("Сменить базу и потерять несохранённые правки в редакторе?"))) {
			return;
		}
		loading = job.disabled = panel.inert = $("guide-open").disabled = true;
		try {
			if (await main.open(id)) {
				current = id;
				setJob(id);
				await openRoles(id);
				await selectGuide(id);
			}
		} finally {
			job.disabled = panel.inert = $("guide-open").disabled = loading = false;
		}
	}

	window.addEventListener("beforeunload", event => {
		if (editors.some(editor => editor.dirty)) { event.preventDefault(); event.returnValue = true; }
	});
	window.addEventListener("devtools:before-reload", event => {
		if (loading || document.querySelector("dialog[open]") || editors.some(editor => editor.dirty || editor.busy)) event.preventDefault();
	});
	window.isCurrentSkillFile = (file, version) => editors.every(editor => editor.current(file, version));
	window.addEventListener("keydown", event => {
		if (!(event.ctrlKey || event.metaKey) || event.code !== "KeyS") return;
		event.preventDefault();
		if (loading || document.querySelector("dialog[open]")) return;
		const button = panel.contains(document.activeElement) ? $("role-save") : $("save");
		if (!button.disabled) button.click();
	});
	const params = new URLSearchParams(location.search);
	const requested = params.get("job");
	changeJob(Object.hasOwn(JOBS, requested) || requested === "roles" ? requested : "PLD").then(() => {
		const key = params.get("skill");
		if (!key || current !== requested) return;
		if (!main.focusSkill(key) && !roles.focusSkill(key)) {
			$("status").textContent = "Умение не найдено · " + key;
			$("status").dataset.state = "error";
		}
	});
})();
