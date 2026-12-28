"use strict";

const $ = id => document.getElementById(id);
const searchMode = new URLSearchParams(location.search).get("source") === "search";
const reasons = {search: "До пересборки поиска", manual: "Ручная копия", jobs: "До изменения профессии", gold: "До сохранения Gold Saucer", combo: "До сохранения комбо", skills: "До сохранения умений", restore: "До восстановления"};
const dateFormat = new Intl.DateTimeFormat("ru-RU", {dateStyle: "short", timeStyle: "medium"});
const pages = new Map();
const options = [];
const setPage = createJobPicker($("page"), value => {
	if (pending || value === $("page").value) return;
	setPage(value);
	showPage();
}, {title: "Страницы и профессии", entries: () => options});
let inventory;
let selected;
let pending = false;

function message(text, error = false) {
	$("status").textContent = text;
	$("status").classList.toggle("error", error);
}

async function request(path = "", body) {
	const response = await fetch((searchMode ? "/__dev/search/backups" : "/__dev/backups") + path, body && {
		method: "POST",
		headers: {"Content-Type": "application/json", "X-DevTools": "backups"},
		body: JSON.stringify(body),
	});
	if (!response.ok) throw new Error(await response.text());
	return response.json();
}

function controls() {
	$("save").disabled = pending || !$("files").querySelector("input:checked");
	$("restore").disabled = pending || !selected || selected.identical;
	for (const el of document.querySelectorAll("#page, #refresh, #note, #history button, #files input")) el.disabled = pending;
}

async function run(action) {
	if (pending) return;
	pending = true;
	controls();
	try {
		await action();
	} catch (error) {
		message(error.message, true);
	} finally {
		pending = false;
		controls();
	}
}

function buildPages() {
	// Учитываем и удалённые файлы, для которых сохранилась история.
	const known = new Set([...inventory.names, ...inventory.entries.flatMap(entry => entry.files.map(f => f.name))]);
	const unassigned = new Set([...known].filter(name => name.endsWith(".json")));
	const previous = $("page").value;
	pages.clear();
	options.length = 0;
	const labels = {"index.html": "Главная", "JobGuide.html": "Боевые профессии", "CraftingGatheringGuide.html": "Ремесло и сбор", "GoldSaucer.html": "Gold Saucer"};
	const add = (name, title, files, code) => {
		pages.set(name, files);
		options.push(code ? {...JOBS[code], code, value: name} : {value: name, label: title, role: "Pages"});
	};
	for (const name of known) {
		if (!name.endsWith(".html")) continue;
		const code = name.match(/^Page\/(\w+)\.html$/)?.[1];
		const job = code && getJob(code);
		const files = [name];
		if (job) {
			for (const path of Object.values(job.files)) {
				const file = path?.replace(/^\//, "");
				if (known.has(file)) {
					files.push(file);
					if (file !== "DB/Skills/RoleActions.json") unassigned.delete(file);
				}
			}
		}
		add(name, labels[name] || name, files, job?.code);
	}
	const system = ["Assets/js/Core/CoreJob.js", "sitemap.xml"].filter(name => known.has(name));
	if (system.length) add("jobs", "Реестр профессий и карта сайта", system);
	if (searchMode) add("search", "Глобальный поиск · CDN", [...unassigned]);
	else if (unassigned.size) add("shared", "Общие данные и меню", [...unassigned]);
	const initial = pages.has("index.html") ? "index.html" : pages.keys().next().value;
	setPage(pages.has(previous) ? previous : initial || "");
}

function shared(name) {
	return /^DB\/Skills\/(RoleActions|Craft|Gathering)\.json$/.test(name);
}

function showPage() {
	selected = null;
	$("comparison").hidden = true;
	$("empty").hidden = false;
	const names = pages.get($("page").value) || [];
	$("files").replaceChildren();
	for (const name of names) {
		if (!inventory.names.includes(name)) continue;
		const label = document.createElement("label");
		const input = document.createElement("input");
		input.type = "checkbox";
		input.value = name;
		input.checked = !shared(name);
		label.append(input, name + (shared(name) ? " · общий" : ""));
		$("files").append(label);
	}
	const entries = inventory.entries.filter(entry => entry.files.some(f => names.includes(f.name)));
	$("total").textContent = entries.length;
	$("history").replaceChildren();
	if (!entries.length) $("history").textContent = "Для этой страницы ещё нет копий.";
	for (const entry of entries) {
		const row = document.createElement("article");
		const time = document.createElement("time");
		time.textContent = dateFormat.format(entry.date);
		const heading = document.createElement("h3");
		heading.textContent = entry.note || reasons[entry.reason];
		const head = document.createElement("div");
		head.className = "entry-head";
		const remove = document.createElement("button");
		remove.className = "delete-copy danger";
		remove.textContent = "Удалить копию";
		remove.setAttribute("aria-label", "Удалить копию от " + time.textContent + " · " + heading.textContent);
		remove.onclick = () => confirmDelete(entry);
		head.append(time, remove);
		row.append(head, heading);
		for (const file of entry.files) {
			if (!names.includes(file.name)) continue;
			const button = document.createElement("button");
			const size = document.createElement("small");
			size.textContent = Math.ceil(file.size / 1024) + " КБ";
			button.append(size, file.name.replace(/^DB\//, ""));
			button.setAttribute("aria-pressed", "false");
			button.onclick = () => run(() => compare(entry, file.name, button));
			row.append(button);
		}
		$("history").append(row);
	}
	message(inventory.damaged.length ? "Не удалось прочитать записей истории: " + inventory.damaged.length : "", !!inventory.damaged.length);
	controls();
}

function confirmDelete(entry) {
	const dialog = $("delete-dialog");
	$("delete-caption").textContent = dateFormat.format(entry.date) + " · " + (entry.note || reasons[entry.reason]);
	$("delete-files").replaceChildren(...entry.files.map(file => {
		const item = document.createElement("li");
		item.textContent = file.name;
		return item;
	}));
	$("confirm-delete").onclick = () => {
		dialog.close();
		run(async () => {
			await request("/delete", {id: entry.id, token: entry.deleteToken});
			await refresh();
			message("Копия от " + dateFormat.format(entry.date) + " удалена. Файлы сайта не изменились.");
		});
	};
	dialog.showModal();
}

$("cancel-delete").onclick = () => $("delete-dialog").close();

async function refresh() {
	inventory = await request();
	buildPages();
	showPage();
}

function sourceView(element, lines, index) {
	element.replaceChildren();
	if (index < 0 || index >= lines.length) {
		element.textContent = lines.join("\n");
		element.scrollTop = index < 0 ? 0 : element.scrollHeight;
		return;
	}
	const mark = document.createElement("mark");
	mark.textContent = lines[index] || " ";
	element.append(lines.slice(0, index).join("\n") + (index ? "\n" : ""), mark, "\n" + lines.slice(index + 1).join("\n"));
	element.scrollTop += mark.getBoundingClientRect().top - element.getBoundingClientRect().top - 70;
}

async function compare(entry, name, button) {
	const data = await request("/preview?" + new URLSearchParams({id: entry.id, name}));
	selected = {name, id: entry.id, date: entry.date, token: data.token, identical: data.identical};
	$("history").querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
	button.setAttribute("aria-pressed", "true");
	$("comparison").hidden = false;
	$("empty").hidden = true;
	$("filename").textContent = name;
	$("date").textContent = "Копия · " + dateFormat.format(entry.date);
	const now = (data.current ?? "Файл удалён").split(/\r?\n/);
	const old = data.saved.split(/\r?\n/);
	let index = 0;
	while (index < Math.max(now.length, old.length) && now[index] === old[index]) index++;
	if (data.current === null || index === Math.max(now.length, old.length)) index = -1;
	sourceView($("current"), now, index);
	sourceView($("saved"), old, index);
	$("difference").textContent = data.identical ? "Версии совпадают" : data.current === null ? "Файл будет создан заново" :
		index < 0 ? "Отличаются переводы строк" : "Первое отличие в строке " + (index + 1);
	message(shared(name) ? "Этот файл используется несколькими профессиями." : "");
}

$("create").onsubmit = event => {
	event.preventDefault();
	run(async () => {
		const names = Array.from($("files").querySelectorAll("input:checked"), el => el.value);
		await request("", {names, note: $("note").value.trim()});
		$("note").value = "";
		await refresh();
		message("Копия создана. Сохранено файлов: " + names.length);
	});
};
$("restore").onclick = () => run(async () => {
	const {id, name, token} = selected;
	const warning = shared(name) ? "\nОбщий файл изменится для всех связанных профессий." : "";
	if (!confirm("Восстановить " + name + " из копии от " + dateFormat.format(selected.date) + "?" + warning +
		"\nТекущая версия на диске останется в истории. Несохранённые изменения в других редакторах в копию не попадут.")) return;
	await request("/restore", {id, name, token});
	await refresh();
	message("Восстановлен " + name + ". Проверьте изменения на диске.");
});
$("files").onchange = controls;
$("refresh").onclick = () => run(refresh);
run(refresh);
