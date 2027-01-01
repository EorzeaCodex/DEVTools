"use strict";

const $ = (id) => document.getElementById(id);
const jobs = jobOptions().filter(job => job.combo);
const setJob = createJobPicker($("job"), switchJob, {entries: () => jobs});
const drafts = new Map();
let state;
let chooseSkill;
let dragging;

function sortable(element, list, index, drop) {
	element.draggable = true;
	element.ondragstart = event => {
		dragging = {list, index};
		event.dataTransfer.effectAllowed = "move";
		event.dataTransfer.setData("text/plain", String(index));
	};
	element.ondragover = event => {
		if (dragging?.list !== list || dragging.index === index) return;
		event.preventDefault();
		element.classList.add("drop");
	};
	element.ondragleave = () => element.classList.remove("drop");
	element.ondragend = () => { dragging = null; };
	element.ondrop = event => {
		event.preventDefault();
		element.classList.remove("drop");
		if (dragging?.list === list && dragging.index !== index) drop(dragging.index);
		dragging = null;
	};
}

function node(tag, text, className) {
	const el = document.createElement(tag);
	if (text != null) el.textContent = text;
	if (className) el.className = className;
	return el;
}

function button(text, click, disabled = false) {
	const el = node("button", text);
	el.onclick = click;
	el.disabled = disabled;
	return el;
}

function message(text, error = false) {
	$("status").textContent = text;
	$("status").classList.toggle("error", error);
}

function blocks(data = state.data) {
	return data.forms ?? data.combos;
}

// Общий обход для простых цепочек, ветвей, форм и групп строк.
function sequences(block) {
	const result = [];
	function visit(part, label) {
		if (part.steps) result.push({steps: part.steps, label});
		if (part.start) result.push({steps: part.start, label: "Начало"});
		part.branches?.forEach((branch, i) => visit(branch, "Ветвь " + (i + 1)));
		if (part.end) result.push({steps: part.end, label: "Завершение"});
		part.rows?.forEach((row, i) => visit(row, "Ряд " + (i + 1)));
		part.sequences?.forEach((steps, i) => result.push({steps, label: label + " · цепочка " + (i + 1)}));
	}
	visit(block, "");
	return result;
}

function stepsOf(block) {
	return sequences(block).flatMap(({steps}) => steps).filter(Boolean);
}

function blankBlock(template) {
	const block = structuredClone(template);
	for (const {steps} of sequences(block)) {
		steps.forEach((step, i) => {
			if (step) steps[i] = {skill: ""};
		});
	}
	for (const part of [block, ...(block.rows || []), ...(block.branches || [])]) {
		if (Array.isArray(part.effect)) part.effect.fill("");
		else if ("effect" in part) part.effect = "";
	}
	return block;
}

function problems() {
	if (!blocks().length) return "Добавьте первый блок.";
	if (!state.data.title.trim()) return "Укажите заголовок раздела.";
	for (const [i, block] of blocks().entries()) {
		const prefix = "Блок " + (i + 1) + ". ";
		if (state.data.forms && !block.title.trim()) return prefix + "Укажите название формы.";
		for (const step of stepsOf(block)) {
			if (!step.skill) return prefix + "Выберите умение для каждой позиции.";
			for (const key of [step.skill, step.previous, step.alternate]) {
				if (key && !state.registry.has(key)) return prefix + "Нет умения " + key + " на странице профессии.";
			}
			if (step.skill === step.previous || step.skill === step.alternate) return prefix + "Связанное умение совпадает с основным.";
		}
	}
	return "";
}

function snapshot() {
	return {data: structuredClone(state.data), index: state.index};
}

function remember() {
	state.undo.push(snapshot());
	if (state.undo.length > 60) state.undo.shift();
	state.redo.length = 0;
}

function edit(change) {
	remember();
	change();
	draw();
}

function historyStep(from, to) {
	if (!from.length) return;
	to.push(snapshot());
	Object.assign(state, from.pop());
	draw();
}

function field(parent, label, obj, key, multi = false) {
	const wrap = node("label", label);
	const input = node(multi ? "textarea" : "input");
	input.value = obj[key] ?? "";
	let changed = false;
	input.oninput = () => {
		if (!changed) remember();
		changed = true;
		obj[key] = input.value;
		if ((key === "caption" || key === "note") && !input.value) delete obj[key];
		refresh();
	};
	input.onblur = () => { changed = false; };
	wrap.append(input);
	parent.append(wrap);
}

function check(parent, label, obj, key) {
	const wrap = node("label", null, "check");
	const input = node("input");
	input.type = "checkbox";
	input.checked = Boolean(obj[key]);
	input.onchange = () => {
		remember();
		if (input.checked) obj[key] = true;
		else delete obj[key];
		refresh();
	};
	wrap.append(input, label);
	parent.append(wrap);
}

function skillInfo(key, fallback) {
	const entry = state.registry.get(key);
	const label = node("span", entry?.skill.name || fallback);
	label.append(node("small", key || "Выбрать умение"));
	if (!entry) return [label];
	const image = node("img");
	image.draggable = false;
	image.alt = "";
	image.src = getIconUrl(entry.skill.skill_icon);
	return [image, label];
}

function showChoices() {
	const query = $("filter").value.trim().toLowerCase();
	const list = $("choices");
	list.replaceChildren();
	for (const [key, {skill}] of state.registry) {
		if (!(skill.name + " " + key).toLowerCase().includes(query)) continue;
		const option = button(null, () => {
			$("picker").close();
			edit(() => chooseSkill(key));
		});
		option.className = "skill";
		option.append(...skillInfo(key));
		list.append(option);
	}
	if (!list.childElementCount) list.append(node("p", "Умение не найдено"));
}

function pick(title, callback) {
	chooseSkill = callback;
	$("pickerTitle").textContent = title;
	$("filter").value = "";
	showChoices();
	$("picker").showModal();
	$("filter").focus();
}

function stepEditor(steps, i) {
	const step = steps[i];
	const slot = node("div", null, "slot");
	const row = node("div", null, "step");
	slot.append(row);
	row.append(node("span", i + 1, "number"));
	if (!step) {
		row.append(node("small", "Пустая ячейка для стрелки"));
		return slot;
	}
	const main = button(null, () => pick("Умение · шаг " + (i + 1), key => { step.skill = key; }));
	main.className = "skill";
	main.append(...skillInfo(step.skill, "＋ Добавить умение"));
	const extra = node("div", null, "extra");
	extra.hidden = true;
	const options = button(step.previous || step.alternate || step.caption ? "Подпись •" : "Подпись", () => {
		extra.hidden = !extra.hidden;
		options.setAttribute("aria-expanded", String(!extra.hidden));
	});
	options.setAttribute("aria-expanded", "false");
	row.append(main, options);
	sortable(row, steps, i, from => edit(() => {
		[steps[i], steps[from]] = [steps[from], steps[i]];
	}));
	for (const d of [-1, 1]) {
		const move = button(d < 0 ? "↑" : "↓", () => edit(() => {
			[steps[i], steps[i+d]] = [steps[i+d], steps[i]];
		}), !steps[i+d]);
		move.title = d < 0 ? "Переместить выше" : "Переместить ниже";
		row.append(move);
	}
	const relation = node("div", null, "actions");
	const kind = node("select");
	kind.append(new Option("Предыдущее", "previous"), new Option("Альтернативное", "alternate"));
	kind.value = step.alternate ? "alternate" : "previous";
	kind.setAttribute("aria-label", "Тип связи");
	kind.onchange = () => {
		const key = step.previous || step.alternate;
		if (key) edit(() => {
			delete step.previous;
			delete step.alternate;
			step[kind.value] = key;
		});
	};
	const related = step.previous || step.alternate;
	if (related) main.lastChild.append(node("small", "(" + (state.registry.get(related)?.skill.name || related) + ")"));
	relation.append(kind, button(state.registry.get(related)?.skill.name || related || "Выбрать связанное", () => {
		pick("Название в скобках", key => { step[kind.value] = key; });
	}));
	if (related) relation.append(button("Убрать", () => edit(() => {
		delete step.previous;
		delete step.alternate;
		delete step.inline;
	})));
	extra.append(relation);
	check(extra, "Скобки в той же строке", step, "inline");
	field(extra, "Дополнительная подпись", step, "caption");
	check(extra, "Подпись с новой строки", step, "breakBeforeCaption");
	slot.append(extra);
	return slot;
}

function blockName(block) {
	if (block.title) return block.title;
	const first = stepsOf(block).find(s => s.skill);
	return state.registry.get(first?.skill)?.skill.name || "Новый блок";
}

function blockFields(parent, block) {
	if (block.title != null) field(parent, "Название формы", block, "title");
	for (const {steps, label} of sequences(block)) {
		if (label) parent.append(node("h3", label, "group"));
		steps.forEach((step, i) => parent.append(stepEditor(steps, i)));
	}
	if (block.effectLabel != null) field(parent, "Подзаголовок", block, "effectLabel");
	const parts = block.branches || block.rows || [];
	parts.forEach((part, i) => {
		const label = (block.branches ? "Ветвь " : "Ряд ") + (i + 1);
		if (part.chances) {
			const chances = node("div", null, "actions");
			part.chances.forEach((_, j) => field(chances, label + " · шанс " + (j + 1), part.chances, j));
			parent.append(chances);
		}
		if (Array.isArray(part.effect)) {
			part.effect.forEach((_, j) => field(parent, label + " · эффект " + (j + 1), part.effect, j, true));
		} else if (part.effect != null && block.layout !== "root_gunbreaker") {
			field(parent, label + " · эффект", part, "effect", true);
		}
	});
	if (block.effect != null) field(parent, "Эффект", block, "effect", true);
}

function draw() {
	const {data, index, templates} = state;
	const list = blocks();
	const block = list[index];
	$("blocks").replaceChildren();
	list.forEach((item, i) => {
		const select = button(null, () => { state.index = i; draw(); });
		const first = stepsOf(item).find(step => step.skill);
		const label = node("span", (i + 1) + ". " + blockName(item));
		label.append(node("small", (item.layout || "Форма") + " · " + stepsOf(item).length + " ум."));
		if (first && state.registry.has(first.skill)) select.append(skillInfo(first.skill)[0]);
		select.append(label);
		select.setAttribute("aria-pressed", String(i === index));
		sortable(select, list, i, from => edit(() => {
			const [item] = list.splice(from, 1);
			list.splice(i, 0, item);
			state.index = i;
		}));
		$("blocks").append(select);
	});
	const template = $("template");
	const selected = template.value;
	template.replaceChildren();
	templates.forEach((t, i) => {
		const name = t.title || t.layout + " · " + stepsOf(t).length + " ум.";
		template.append(new Option(name + (t.rows ? " · " + blockName(t) : ""), i));
	});
	if (selected && templates[selected]) template.value = selected;
	$("heading").textContent = block ? "Блок " + (index + 1) + " · " + (block.layout || "Форма") : "Новая схема";
	$("up").disabled = index <= 0;
	$("down").disabled = index >= list.length - 1;
	$("remove").disabled = $("duplicate").disabled = !block;
	$("editor").replaceChildren();
	if (block) blockFields($("editor"), block);
	else $("editor").append(node("p", "Выберите шаблон и нажмите «Добавить блок».", "hint"));
	const fields = $("fields");
	fields.replaceChildren();
	field(fields, "Название раздела", data, "title");
	field(fields, "Введение", data, "description", true);
	if (data.forms) field(fields, "Подзаголовок", data, "subtitle");
	else {
		field(fields, "Левая колонка", data, "sequenceLabel");
		field(fields, "Правая колонка", data, "effectLabel");
	}
	field(fields, "Примечание", data, "note", true);
	$("filename").textContent = getJob(state.job).files.combo;
	refresh();
}

function preview() {
	// Пустой шаг сохраняет место в цепочке. null обозначает разрыв ветки.
	const target = $("preview");
	target.className = "combo-panel";
	SiteCore.renderCombos(target, state.data, state.registry, (skill, css, label) => {
		const link = node("a", null, css);
		link.append(SiteCore.skillIcon(skill), label);
		return link;
	});
}

function serialize(data) {
	return JSON.stringify(data, null, "\t").replace(/\{\n\s*"skill": [^{}]+?\n\s*\}/g, step =>
		step.replace(/,\n\s*/g, ", ").replace(/\n\s*/g, "")
	) + "\n";
}

function refresh() {
	$("undo").disabled = !state.undo.length;
	$("redo").disabled = !state.redo.length;
	$("json").value = serialize(state.data);
	let error = problems();
	try {
		preview();
	} catch (e) {
		error = "Ошибка предпросмотра. " + e.message;
	}
	$("copy").disabled = $("download").disabled = Boolean(error);
	$("save").disabled = Boolean(error || state.saving || !state.version);
	message(error || "Схема готова · блоков " + blocks().length + " · умений " + blocks().flatMap(stepsOf).length, Boolean(error));
}

async function loadJob(job) {
	const {name, files} = getJob(job);
	const file = name + ".json";
	const [skills, response] = await Promise.all([
		fetch(files.skills, {cache: "no-store"}),
		fetch(files.combo, {cache: "no-store"}),
	]);
	if (!response.ok) throw new Error("HTTP " + response.status);
	if (!skills.ok) throw new Error("Умения · HTTP " + skills.status);
	const db = await skills.json();
	const skillsVersion = skills.headers.get("ETag");
	const original = await response.json();
	const version = response.headers.get("ETag");
	const registry = new Map();
	const groups = SiteCore.groupSkills(db, JOBS[job].role, job);
	for (const skill of groups.pve[0].items) registry.set(skill.key, {skill});
	if (!registry.size) throw new Error("Нет активных умений PvE.");
	const templates = [];
	for (const block of blocks(original)) {
		if (original.forms || block.rows || !templates.some(t => sameShape(block, t))) templates.push(block);
	}
	return {job, file, registry, templates, version, skillsVersion, original, data: structuredClone(original), index: 0, undo: [], redo: []};
}

async function switchJob(job) {
	if (job === state?.job || $("job").disabled) return;
	const previous = state;
	$("job").disabled = true;
	$("workspace").hidden = true;
	for (const id of ["undo", "redo", "copy", "download", "save"]) $(id).disabled = true;
	message("Загрузка " + job + "…");
	try {
		const cached = drafts.get(job);
		if (!cached || (!cached.saving && !cached.undo.length && !cached.redo.length)) {
			drafts.set(job, await loadJob(job));
		}
		state = drafts.get(job);
		previewPalette(job);
		$("template").replaceChildren();
		draw();
		setJob(job);
		$("workspace").hidden = false;
	} catch (e) {
		state = previous;
		if (state) {
			previewPalette(state.job);
			draw();
			$("workspace").hidden = false;
		}
		message("Не удалось открыть " + job + ". " + e.message + " Откройте редактор через локальный HTTP-сервер.", true);
	} finally {
		$("job").disabled = false;
	}
}

function moveBlock(delta) {
	edit(() => {
		const list = blocks();
		const [item] = list.splice(state.index, 1);
		state.index += delta;
		list.splice(state.index, 0, item);
	});
}

function showJSON(show) {
	$("scroll").hidden = show;
	$("json").hidden = !show;
	$("source").setAttribute("aria-pressed", String(show));
	$("visual").setAttribute("aria-pressed", String(!show));
}

async function saveToDatabase() {
	const draft = state;
	const json = $("json").value;
	if (!confirm("Сохранить изменения в DB/Combo/" + draft.file + "?")) return;
	draft.saving = true;
	$("save").disabled = true;
	try {
		const response = await fetch(getJob(draft.job).files.combo, {
			method: "PUT",
			headers: {"Content-Type": "application/json", "X-DevTools": "combo", "If-Match": draft.version, "X-Skills-Version": draft.skillsVersion},
			body: json,
		});
		if (!response.ok) throw new Error(await response.text());
		draft.version = response.headers.get("ETag");
		draft.original = JSON.parse(json);
		draft.exported = null;
		if (state === draft) message(serialize(draft.data) === json
			? draft.file + " сохранён на диске."
			: "Версия сохранена. Есть более новые несохранённые правки.");
	} catch (error) {
		if (state === draft) message("Не удалось сохранить. " + error.message, true);
	} finally {
		draft.saving = false;
		if (state === draft) $("save").disabled = $("download").disabled || !draft.version;
	}
}

function initEditor() {
	$("save").onclick = saveToDatabase;
	$("filter").oninput = showChoices;
	$("close").onclick = () => $("picker").close();
	$("visual").onclick = () => showJSON(false);
	$("source").onclick = () => showJSON(true);
	$("undo").onclick = () => historyStep(state.undo, state.redo);
	$("redo").onclick = () => historyStep(state.redo, state.undo);
	$("up").onclick = () => moveBlock(-1);
	$("down").onclick = () => moveBlock(1);
	$("duplicate").onclick = () => edit(() => {
		const copy = structuredClone(blocks()[state.index]);
		blocks().splice(++state.index, 0, copy);
	});
	$("remove").onclick = () => edit(() => {
		blocks().splice(state.index, 1);
		state.index = Math.max(0, Math.min(state.index, blocks().length - 1));
	});
	$("new").onclick = () => edit(() => {
		blocks().length = 0;
		state.index = 0;
	});
	$("reset").onclick = () => edit(() => {
		state.data = structuredClone(state.original);
		state.index = 0;
	});
	$("add").onclick = () => edit(() => {
		const block = blankBlock(state.templates[$("template").value]);
		state.index = blocks().push(block) - 1;
	});
	$("import").onclick = () => $("file").click();
	$("file").onchange = async () => {
		const file = $("file").files[0];
		$("file").value = "";
		if (!file) return;
		const draft = state;
		try {
			const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
			if (state !== draft) return;
			validateCombo(data, state.original, state.registry);
			edit(() => { state.data = data; state.index = 0; });
		} catch (e) {
			message("Импорт отменён. " + e.message, true);
		}
	};
	$("copy").onclick = async () => {
		try {
			const draft = state;
			const json = $("json").value;
			await navigator.clipboard.writeText(json);
			draft.exported = json;
			message("JSON скопирован.");
		} catch {
			showJSON(true);
			$("json").select();
			message("Текст выделен. Нажмите Ctrl+C для копирования.");
		}
	};
	$("download").onclick = () => {
		const link = node("a");
		link.href = URL.createObjectURL(new Blob([$("json").value], {type: "application/json;charset=utf-8"}));
		link.download = state.file;
		link.click();
		state.exported = $("json").value;
		setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	};
	const requested = new URLSearchParams(location.search).get("job");
	if (jobs.length) switchJob(jobs.find(job => job.code === requested)?.code || jobs[0].code);
	else message("Нет профессий с комбо.", true);
}

function protectDrafts(event) {
	for (const draft of drafts.values()) {
		const json = serialize(draft.data);
		if (json === serialize(draft.original) || json === draft.exported) continue;
		event.preventDefault();
		event.returnValue = true;
		break;
	}
}

window.addEventListener("beforeunload", protectDrafts);

initEditor();
