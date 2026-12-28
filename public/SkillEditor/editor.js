"use strict";

(() => {
	const $ = id => document.getElementById(id);
	const {labels, forJob, isSkill, check, serialize} = SkillData;
	const el = (tag, text) => {
		const node = document.createElement(tag);
		if (text != null) node.textContent = text;
		return node;
	};
	const plain = text => String(text ?? "").replace(/<br\s*\/?>/gi, "\n");
	const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	const group = key => key.replace(/ \d+$/, "");
	const groups = {
		"PVE Skill": "Активные умения · PvE", "PVP Skill": "Умения · PvP", "PVP Skill LB": "Limit Break · PvP",
		Trait: "Пассивные умения", Traits: "Пассивные умения", Action: "Активные умения",
		"Role Action": "Ролевые умения", "PVP Actions": "Общие умения · PvP", "PVP Role Action": "Ролевые умения · PvP",
		"Pet Actions": "Умения питомца", "Gatherer Role": "Умения собирателей", "Gatherer Traits": "Пассивные умения",
	};
	const dirty = new Set();
	const past = [], future = [];
	const buttons = new Map();
	let code, path, source, tag, original, data, key, craft, shared, busy = false, onlyChanged = false;
	let catalog;

	function status(text, state = "") {
		$("status").textContent = text;
		$("status").dataset.state = state;
	}

	for (const [id, info] of Object.entries(JOBS)) {
		$("job").add(new Option(id + " · " + info.name.replace(/([a-z])([A-Z])/g, "$1 $2"), id));
	}
	$("job").add(new Option("Общие и ролевые умения", "roles"));

	async function open(id) {
		if (dirty.size && !confirm("Сменить базу и потерять несохранённые правки?")) {
			$("job").value = code;
			return;
		}
		const job = getJob(id);
		const url = job ? job.files.skills : dbUrl(CONFIG.DB.ROLE_ACTIONS);
		$("job").disabled = true;
		$("workspace").inert = busy = true;
		$("download").disabled = $("save").disabled = true;
		status("Загружаю умения…");
		try {
			const response = await fetch(url, {cache: "no-store"});
			if (!response.ok) throw Error(url + " · HTTP " + response.status);
			const text = await response.text();
			const db = JSON.parse(text);
			const keys = Object.keys(db).filter(k => isSkill(db[k]));
			if (!keys.length) throw Error("Нет записей умений в " + url);
			code = id;
			path = url;
			source = text;
			tag = response.headers.get("ETag");
			original = db;
			data = structuredClone(db);
			craft = ["Craft", "Gathering"].includes(job?.role);
			shared = !job || Object.values(JOBS).filter(info => info.shared && info.shared === JOBS[id].shared).length > 1;
			$("source").textContent = path;
			$("shared").hidden = !shared;
			$("shared").textContent = job
				? "Общий файл. Поля с пометкой " + code + " относятся только к этой профессии. Остальные правки затронут все профессии в файле."
				: "Общий файл. Изменения появятся у всех профессий, использующих выбранное умение.";
			dirty.clear();
			past.length = future.length = 0;
			onlyChanged = false;
			$("query").value = "";
			$("group").replaceChildren(new Option("Все разделы", ""));
			for (const g of new Set(keys.map(group))) $("group").add(new Option(groups[g] || g, g));
			buttons.clear();
			$("list").replaceChildren();
			for (const k of keys) {
				const button = el("button");
				const img = new Image(34, 34);
				img.alt = "";
				img.loading = "lazy";
				button.append(img, el("span"));
				button.onclick = () => select(k);
				buttons.set(k, button);
				updateButton(k);
				$("list").append(button);
			}
			$("list").append(el("p", "Умений не найдено"));
			$("workspace").hidden = false;
			select(keys[0]);
			$("list").scrollTop = 0;
			status(tag ? "Все изменения сохранены" : "Для записи запустите сервер DEVTools", tag ? "" : "error");
		} catch (error) {
			$("job").value = code || "";
			status(error.message, "error");
		} finally {
			$("workspace").inert = $("job").disabled = busy = false;
			controls();
		}
	}

	function updateButton(k) {
		const item = forJob(data[k], code);
		const button = buttons.get(k);
		const icon = getIconUrl(item.skill_icon);
		if (icon && button.firstChild.getAttribute("src") !== icon) button.firstChild.src = icon;
		button.lastChild.replaceChildren(item.name || "Без названия", el("small", k + (item.level ? " · Ур. " + item.level : "")));
		button.toggleAttribute("data-edited", dirty.has(k));
		button.dataset.search = [k, item.name, item.content, item.level, item.classification].join(" ").toLowerCase();
	}

	function filter() {
		const q = $("query").value.trim().toLowerCase(), g = $("group").value;
		let count = 0;
		for (const [k, btn] of buttons) {
			btn.hidden = (onlyChanged && !dirty.has(k)) || Boolean(g && group(k) !== g) || !btn.dataset.search.includes(q);
			if (!btn.hidden) count++;
		}
		$("total").textContent = count;
		$("list").lastChild.hidden = count > 0;
	}

	function controls() {
		$("changed").textContent = "Правки · " + dirty.size;
		$("changed").setAttribute("aria-pressed", String(onlyChanged));
		$("reset").disabled = !dirty.has(key);
		$("undo").disabled = !past.length;
		$("redo").disabled = !future.length;
		$("download").disabled = busy || !data;
		$("save").disabled = busy || !tag || !dirty.size;
	}

	function areaPicker(value) {
		const group = el("fieldset");
		group.className = "full area-picker";
		group.append(el("legend", labels.radius_img));
		const grid = el("div");
		for (const name of SkillData.radii) {
			const choice = el("label"), radio = el("input");
			radio.type = "radio";
			radio.name = "radius_img";
			radio.value = name;
			radio.checked = name === value;
			const image = new Image(32, 32);
			image.alt = "";
			image.src = "/Assets/images/DoWDoM/Radius/" + name + ".png";
			radio.onchange = () => {
				if (!radio.checked || data[key].radius_img === name) return;
				remember();
				apply({...data[key], radius_img: name});
			};
			choice.append(radio, image, name);
			grid.append(choice);
		}
		group.append(grid);
		$("fields").append(group);
	}

	function mpField(value) {
		const box = el("div"), label = el("label"), toggle = el("input"), input = el("input");
		box.className = "mp-field";
		toggle.id = "use-mp";
		toggle.type = "checkbox";
		toggle.checked = value !== undefined;
		label.append(toggle, "Стоимость MP");
		input.id = "field-cost";
		input.setAttribute("aria-label", "Значение MP");
		input.value = value ?? original[key].cost ?? "-";
		input.hidden = !toggle.checked;
		const off = el("span", "Без MP");
		off.hidden = toggle.checked;
		box.append(label, input, off);
		$("fields").append(box);
		toggle.onchange = () => {
			remember();
			input.hidden = !toggle.checked;
			off.hidden = toggle.checked;
			const row = SkillData.setMP(data[key], toggle.checked ? input.value : undefined);
			apply(row);
			if (toggle.checked) input.focus();
		};
		let typing = false;
		input.onblur = () => { typing = false; };
		input.oninput = () => {
			if (!typing) remember();
			typing = true;
			apply({...data[key], cost: input.value});
		};
	}

	function fieldInput(field, value) {
		const label = el("label", labels[field] + (typeof data[key][field] === "object" ? " · " + code : ""));
		const input = el(field === "content" ? "textarea" : "input");
		input.id = "field-" + field;
		if (field === "content") {
			label.className = "full";
			input.rows = 5;
			input.placeholder = "Каждая новая строка станет переносом в таблице";
		}
		if (["name", "classification", "requires"].includes(field)) label.className = "wide";
		if (["level", "number"].includes(field)) input.inputMode = "numeric";
		if (field === "eorzeadb") input.placeholder = "https://eu.finalfantasyxiv.com/…";
		if (["classification", "cast", "recast", "range", "radius", "job_icon", "cost"].includes(field)) {
			const choices = el("datalist");
			choices.id = "options-" + field;
			const values = new Set(Object.values(original).map(row => row?.[field]).filter(Boolean));
			for (const v of values) choices.append(new Option(v, v));
			input.setAttribute("list", choices.id);
			label.append(choices);
		}
		input.value = field === "content" ? plain(value) : value ?? "";
		const asset = field === "eorzeadb" || field === "skill_icon";
		if (field === "skill_icon") {
			const row = el("span"), choose = el("button", "Выбрать");
			row.className = "actions";
			choose.onclick = pick;
			row.append(input, choose);
			label.append(row);
		} else label.append(input);
		$(asset ? "links" : "fields").append(label);
		let typing = false;
		input.onblur = () => { typing = false; };
		input.oninput = () => {
			const row = structuredClone(data[key]);
			let text = input.value;
			if (field === "content") {
				const old = forJob(original[key], code).content;
				text = text === plain(old) ? old : text.replaceAll("\n", old?.match(/<br\s*\/?>/i)?.[0] || "<br>");
			}
			if (typeof row[field] === "object") row[field][code] = text;
			else if (field === "eorzeadb" && !text && !Object.hasOwn(original[key], field)) delete row[field];
			else row[field] = text;
			if (equal(row, data[key])) return;
			if (!typing) remember();
			typing = true;
			apply(row);
		};
	}

	function select(k) {
		buttons.get(key)?.removeAttribute("aria-current");
		key = k;
		buttons.get(k).setAttribute("aria-current", "true");
		$("fields").replaceChildren();
		$("links").replaceChildren();
		$("key").textContent = k;
		const item = forJob(data[k], code);
		for (const field of Object.keys(labels)) {
			if (field === "radius_img" && item.radius_img) areaPicker(item.radius_img);
			else if (field === "cost" && !craft && SkillData.supportsMP(item)) {
				if (item.cost !== undefined || original[key].cost !== undefined ||
					(group(key) === "PVE Skill" && Object.keys(original).some(k => group(k) === group(key) && original[k].cost))) {
					mpField(item.cost);
				}
			} else if (typeof item[field] === "string" || field === "eorzeadb") fieldInput(field, item[field]);
		}
		filter();
		controls();
		preview();
	}

	function remember() {
		past.push({key, row: data[key]});
		if (past.length > 200) past.shift();
		future.length = 0;
	}

	function apply(row, redraw = false) {
		data[key] = row;
		if (equal(original[key], row)) dirty.delete(key);
		else dirty.add(key);
		updateButton(key);
		if (redraw) {
			select(key);
			buttons.get(key).scrollIntoView({block: "nearest"});
		} else {
			filter();
			controls();
			preview();
		}
		status(dirty.size ? "Изменено умений · " + dirty.size : "Нет несохранённых правок", dirty.size ? "dirty" : "");
	}

	function move(from, to) {
		const change = from.pop();
		to.push({key: change.key, row: data[change.key]});
		buttons.get(key).removeAttribute("aria-current");
		key = change.key;
		apply(change.row, true);
	}

	const headings = {
		skill: "Название умения", jobclass: "Уровень получения", classification: "Тип",
		requires: "Требования", cast: "Длительность применения", recast: "Время восстановления",
		cost: "Стоимость", distant_range: "Дальность / радиус", content: "Эффект",
	};

	function preview() {
		const item = forJob(data[key], code);
		const prev = forJob(original[key], code);
		$("title").textContent = item.name || "Без названия";
		let error = "";
		for (const [field, value] of Object.entries(item)) {
			if (typeof value !== "string") continue;
			const issue = check(field, value);
			const invalid = issue && prev[field] !== value;
			if (issue && !invalid) error ||= labels[field] + " — проверьте исходное значение";
			$("field-" + field)?.toggleAttribute("aria-invalid", Boolean(invalid));
			if (invalid) {
				error = labels[field] + " — " + issue;
				if (["eorzeadb", "skill_icon"].includes(field)) $("assets").open = true;
			}
			// CoreDB формирует HTML. Вводим в него только текст, разрешённые адреса и переносы.
			if (field === "eorzeadb" || field === "skill_icon") {
				if (issue) item[field] = "";
			} else {
				item[field] = plain(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
					.replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("\n", "<br>");
			}
		}
		$("error").textContent = error;
		const url = getIconUrl(item.skill_icon);
		if ($("icon").getAttribute("src") !== url) $("icon").src = url;
		const row = el("tr"), header = el("tr");
		// Ремесленные строки берут код профессии из body.id.
		const previousId = document.body.id;
		try {
			if (craft) document.body.id = code;
			row.innerHTML = craft ? renderSkillCraft(item) : renderSkill(item);
		} finally {
			document.body.id = previousId;
		}
		for (const cell of row.cells) {
			const name = cell.classList[0];
			let title = headings[name];
			if (name === "cost") title += craft ? (JOBS[code].role === "Craft" ? " CP" : " GP") : " MP";
			if (!["skill", "content"].includes(name)) cell.dataset.label = title;
			header.append(el("th", title));
		}
		for (const link of row.querySelectorAll("a")) {
			link.target = "_blank";
			link.rel = "noopener";
		}
		$("columns").replaceChildren(header);
		$("preview").replaceChildren(row);
	}

	async function pick() {
		$("picker").showModal();
		$("icon-query").value = "";
		$("icon-query").focus();
		$("tiles").replaceChildren(el("p", "Загружаю каталог…"));
		if (!catalog) {
			try {
				const result = await loadJSON(cdnUrl(CONFIG.CDN.SEARCH));
				catalog = result.flatMap(({job, skills}) => skills.map(s => ({...s, job})));
			} catch {
				$("tiles").replaceChildren(el("p", "Каталог недоступен. Вставьте имя файла или ссылку в поле иконки."));
				return;
			}
		}
		showIcons();
	}

	function showIcons() {
		if (!catalog) return;
		const term = $("icon-query").value.trim().toLowerCase();
		const tiles = $("tiles");
		tiles.replaceChildren();
		const matches = catalog.filter(s => (s.skill + " " + s.job).toLowerCase().includes(term));
		for (const entry of matches.slice(0, 100)) {
			const tile = el("button"), img = new Image(40, 40);
			img.loading = "lazy";
			img.alt = "";
			img.src = getIconUrl(entry.icon);
			tile.append(img, entry.skill, el("small", entry.job));
			tile.onclick = () => {
				const input = $("field-skill_icon");
				input.value = craft ? getIconUrl(entry.icon) : entry.icon;
				input.dispatchEvent(new Event("input"));
				$("picker").close();
			};
			tiles.append(tile);
		}
		if (!matches.length) tiles.append(el("p", "Ничего не найдено"));
		if (matches.length > 100) tiles.append(el("p", "Показаны первые 100 иконок. Уточните поиск."));
		tiles.scrollTop = 0;
	}

	function review() {
		for (const k of dirty) {
			try {
				SkillData.validate({[k]: data[k]}, {[k]: original[k]});
			} catch (error) {
				select(k);
				status(error.message, "error");
				return;
			}
		}
		$("destination").textContent = path + (shared ? " · Общая база" : "");
		$("changes").replaceChildren();
		for (const k of dirty) {
			const before = forJob(original[k], code), after = forJob(data[k], code);
			const section = el("section");
			section.append(el("strong", k + " · " + after.name));
			for (const [field, title] of Object.entries(labels)) {
				if (before[field] === after[field]) continue;
				section.append(el("p", field === "cost" && !craft ? "Стоимость MP" : title), el("del", "− " + (plain(before[field]) || "—")), el("ins", "+ " + (plain(after[field]) || "—")));
			}
			$("changes").append(section);
		}
		$("review").showModal();
		$("changes").scrollTop = 0;
		$("cancel").focus();
	}

	async function save() {
		$("review").close();
		if (busy || !dirty.size) return;
		$("workspace").inert = $("job").disabled = busy = true;
		controls();
		status("Сохраняю…");
		try {
			const response = await fetch(path, {
				method: "PUT", headers: {"Content-Type": "application/json", "If-Match": tag, "X-DevTools": "skills"},
				body: serialize(data, source),
			});
			if (!response.ok) throw Error(await response.text() || "Ошибка записи · HTTP " + response.status);
			tag = response.headers.get("ETag");
			original = structuredClone(data);
			for (const k of dirty) buttons.get(k).removeAttribute("data-edited");
			dirty.clear();
			onlyChanged = false;
			filter();
			status("Сохранено · Предыдущая версия в разделе «Копии»", "ok");
		} catch (error) {
			status(error.message, "error");
		} finally {
			$("workspace").inert = $("job").disabled = busy = false;
			controls();
		}
	}

	$("job").onchange = () => open($("job").value);
	$("query").oninput = $("group").onchange = filter;
	$("changed").onclick = () => { onlyChanged = !onlyChanged; filter(); controls(); };
	$("undo").onclick = () => move(past, future);
	$("redo").onclick = () => move(future, past);
	$("reset").onclick = () => { remember(); apply(original[key], true); };
	$("close").onclick = () => $("picker").close();
	$("icon-query").oninput = showIcons;
	$("save").onclick = review;
	$("cancel").onclick = () => $("review").close();
	$("confirm").onclick = save;
	$("download").onclick = () => {
		const link = el("a");
		link.href = URL.createObjectURL(new Blob([serialize(data, source)], {type: "application/json"}));
		link.download = path.split("/").pop();
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	};
	window.addEventListener("beforeunload", event => {
		if (dirty.size) { event.preventDefault(); event.returnValue = true; }
	});
	window.addEventListener("devtools:before-reload", event => {
		if (dirty.size || busy) event.preventDefault();
	});
	window.isCurrentSkillFile = (file, version) => file !== path || version === tag;
	window.addEventListener("keydown", event => {
		if ((event.ctrlKey || event.metaKey) && event.code === "KeyS") {
			event.preventDefault();
			if (!$("save").disabled && !document.querySelector("dialog[open]")) review();
		}
	});
	const requested = new URLSearchParams(location.search).get("job");
	$("job").value = Object.hasOwn(JOBS, requested) ? requested : "PLD";
	open($("job").value);
})();
