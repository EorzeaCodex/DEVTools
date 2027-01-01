"use strict";

function createSkillEditor(prefix = "") {
	const $ = id => document.getElementById(prefix + id);
	const scoped = Boolean(prefix);
	let view, snapshotSE, pairsSE, reviewsSE, reviewEffect, updateGuidePage;
	const {labels, forJob, isSkill, check, serialize} = SkillData;
	const el = (tag, text) => {
		const node = document.createElement(tag);
		if (text != null) node.textContent = text;
		return node;
	};
	const plain = text => String(text ?? "").replace(/<br\s*\/?>/gi, "\n");
	const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	const group = SkillOrder.section;
	const groups = {
		"PVE Skill": "Активные умения · PvE", "PVP Skill": "Умения · PvP", "PVP Skill LB": "Limit Break · PvP",
		Trait: "Пассивные умения", Traits: "Пассивные умения", Action: "Активные умения",
		"Role Action": "Ролевые умения · PvE", "PVP Actions": "Общие умения · PvP", "PVP Role Action": "Ролевые умения · PvP",
		"Pet Actions": "Умения питомца", "Specialist Actions": "Умения специалиста", "Gatherer Role": "Умения собирателей", "Gatherer Traits": "Пассивные умения",
	};
	const roleNames = {
		Tank: "Tank", Healer: "Healer", MeleeDPS: "Melee", PhysicalRangedDPS: "Physical Ranged",
		MagicalRangedDPS: "Magical Ranged", PhysicalDPS: "Physical Ranged", MagicalDPS: "Magical Ranged",
	};
	const groupName = g => g.startsWith("RT ") ? "Пассивные · " + (roleNames[g.slice(3)] || g.slice(3)) : groups[g] || g;
	function roleLabel(k, item) {
		const roles = [item.job_class_01, item.job_class_02, item.job_class_03].filter(Boolean).map(r => roleNames[r] || r);
		const type = group(k);
		if (type.startsWith("RT ")) return groupName(type);
		return roles.length ? roles.join(", ") : groupName(type);
	}
	const dirty = new Set();
	const past = [], future = [];
	const buttons = new Map();
	let code, path, source, tag, original, data, key, craft, shared, busy = false, onlyChanged = false;
	let catalog, order, layout, dragged, plan;
	let flags = {};
	let drafts = {}, sequence = 1000000;
	const baseline = k => drafts[k]?.row || original?.[k];

	function status(text, state = "") {
		$("status").textContent = text;
		$("status").dataset.state = state;
	}

	function clear() {
		$("workspace").hidden = true;
		$("save").disabled = true;
		$("source").textContent = "";
		status("");
		path = tag = snapshotSE = pairsSE = undefined;
		dirty.clear();
		past.length = future.length = 0;
	}

	function arrange() {
		// Это лишь представление общей базы. Не перенумеровываем чужие строки.
		if (scoped) return {output: data, changes: new Map(), mapping: new Map(order.map(k => [k, k]))};
		return SkillOrder.arrange(data, order, code === "roles");
	}

	async function open(id, context = null) {
		const job = getJob(id);
		const url = job ? job.files.skills : dbUrl(CONFIG.DB.ROLE_ACTIONS);
		$("workspace").inert = busy = true;
		if (!scoped) $("download").disabled = true;
		$("save").disabled = true;
		status("Загружаю умения…");
		try {
			const response = await fetch(url, {cache: "no-store"});
			if (!response.ok) throw Error(url + " · HTTP " + response.status);
			const text = await response.text();
			const db = JSON.parse(text.replace(/^\uFEFF/, ""));
			const keys = context?.keys || SkillOrder.keys(db);
			const missing = keys.find(k => !isSkill(db[k]));
			if (missing) throw Error("Нет записи «" + missing + "» в " + url);
			if (!keys.length) throw Error("Нет записей умений в " + url);
			snapshotSE = pairsSE = undefined;
			$("se-load").hidden = true;
			flags = {};
			view = context;
			code = id;
			if (!scoped) previewPalette(code);
			path = url;
			source = text;
			tag = response.headers.get("ETag");
			original = db;
			drafts = {};
			sequence = 1000000;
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
			order = scoped ? view.keys : SkillOrder.keys(db);
			layout = arrange();
			$("group").replaceChildren(new Option("Все разделы", ""));
			updateList();
			if (scoped) $("group").value = group(keys[0]);
			$("workspace").hidden = false;
			select(buttons.keys().next().value);
			$("list").scrollTop = 0;
			status(tag ? "Все изменения сохранены" : "Для записи запустите сервер DEVTools", tag ? "" : "error");
			return true;
		} catch (error) {
			status(error.message, "error");
		} finally {
			$("workspace").inert = busy = false;
			controls();
		}
	}

	function updateList() {
		matchGuide();
		const scroll = $("list").scrollTop;
		buttons.clear();
		$("list").replaceChildren();
		let keys = scoped ? order : SkillOrder.keys(layout.output);
		if (code === "BLU" || code === "BST") {
			const sections = SiteCore.groupSkills(layout.output, JOBS[code].role, code).skill;
			const visible = new Set(sections.flatMap(g => g.items.map(item => item.key)));
			keys = [...visible, ...keys.filter(k => !visible.has(k))];
		}
		const previous = $("group").value;
		$("group").replaceChildren(new Option("Все разделы", ""));
		const available = new Set(keys.map(group));
		for (const g of available) $("group").add(new Option(groupName(g), g));
		$("group").value = available.has(previous) ? previous : "";
		const origins = new Map([...layout.mapping].map(([old, next]) => [next, old]));
		for (const displayed of keys) {
			const k = origins.get(displayed) || displayed;
			const button = el("button");
			const img = new Image(34, 34);
			img.alt = "";
			img.loading = "lazy";
			img.draggable = false;
			button.append(img, el("span"));
			button.onclick = () => select(k);
			if (code !== "roles" && group(k) !== k && !(code === "BLU" && group(k) === "Action")) {
				button.draggable = true;
				button.ondragstart = event => {
					event.dataTransfer.effectAllowed = "move";
					event.dataTransfer.setData("text/plain", k);
					dragged = k;
				};
				button.ondragend = () => { dragged = null; };
				button.ondragover = event => {
					if (!dragged || group(dragged) !== group(k) || dragged === k) return;
					event.preventDefault();
					button.classList.add("drop-target");
				};
				button.ondragleave = () => button.classList.remove("drop-target");
				button.ondrop = event => {
					event.preventDefault();
					button.classList.remove("drop-target");
					if (dragged && group(dragged) === group(k)) relocate(dragged, siblings(k).indexOf(k));
					dragged = null;
				};
			}
			buttons.set(k, button);
			updateButton(k);
			$("list").append(button);
		}
		$("list").append(el("p", "Умений не найдено"));
		$("list").scrollTop = scroll;
	}

	const siblings = k => order.filter(item => group(item) === group(k));
	const displayKey = k => layout.mapping.get(k) || k;

	function positionControls() {
		if (scoped) return;
		const items = siblings(key);
		if (code === "BLU" && group(key) === "Action") items.sort((a, b) => data[a].number - data[b].number);
		$("ordering").hidden = !layout.mapping.has(key);
		const i = items.indexOf(key);
		$("position").replaceChildren(...items.map((_, n) => new Option((n + 1) + " из " + items.length, n)));
		$("position").value = String(i);
		$("up").disabled = i <= 0;
		$("down").disabled = i >= items.length - 1;
		$("position").disabled = items.length < 2;
		if (code === "roles" || (code === "BLU" && group(key) === "Action")) {
			$("up").disabled = $("down").disabled = $("position").disabled = true;
			$("position").title = code === "roles" ? "Порядок определяет ядро сайта" : "Порядок заклинаний задаёт поле «Номер»";
		} else $("position").title = "";
		$("delete-skill").disabled = order.length <= 1 || (code === "roles" && (group(key) === "PVP Role Action" || key === group(key)));
	}

	function relocate(k, position) {
		const next = SkillOrder.move(order, k, position);
		if (equal(order, next)) return;
		remember();
		order = next;
		rebuild(k);
	}

	// После вставки выбранный образец определяет допустимые поля и страницы.
	function chooseTemplate() {
		const prefix = $("add-group").value;
		const templates = SkillOrder.keys(original).filter(k => group(k) === prefix && k !== prefix);
		const items = siblings(prefix);
		const preferred = drafts[key]?.template || key;
		const sample = templates.includes(preferred) ? preferred : templates[0];
		$("add-template").replaceChildren(...templates.map(k =>
			new Option(forJob(original[k], code).name + " · " + k, k)));
		$("add-template").value = sample;
		updateEffectHint();
		const options = items.map((k, i) => new Option((i + 1) + " · перед " + forJob(data[k], code).name, i));
		options.push(new Option((items.length + 1) + " · в конец", items.length));
		$("add-position").replaceChildren(...options);
		$("add-position").value = String(items.includes(key) ? items.indexOf(key) + 1 : items.length);
		$("add-position").disabled = code === "roles" || (code === "BLU" && prefix === "Action");
		if ($("add-position").disabled) $("add-position").value = String(items.length);
		$("add-hint").textContent = code === "roles"
			? "Ядро учитывает поля роли и уровень. Ключи других умений сохранятся."
			: shared ? "Общая база. Новая строка и её начальные значения появятся у всех профессий образца."
			: "Образец задаёт набор полей. Его числовой id и ссылка на задание не копируются.";
	}

	function updateEffectHint() {
		const sharedEffect = typeof original[$("add-template").value].content === "object";
		$("add-content").required = sharedEffect;
		$("add-content").placeholder = sharedEffect
			? "Укажи начальный эффект для всех профессий образца"
			: "Можно заполнить в редакторе перед сохранением";
	}

	function startAdding() {
		const sections = [...new Set(SkillOrder.keys(original).filter(k => group(k) !== k && group(k) !== "PVP Role Action").map(group))];
		$("add-group").replaceChildren(...sections.map(g => new Option(groupName(g), g)));
		const preferred = $("group").value || group(key);
		$("add-group").value = sections.includes(preferred) ? preferred : sections[0];
		$("add-name").value = $("add-content").value = $("add-error").textContent = "";
		$("add-copy").checked = false;
		chooseTemplate();
		$("add-dialog").showModal();
		$("add-name").focus();
	}

	function insertSkill(event) {
		event.preventDefault();
		const name = $("add-name").value.trim();
		const problem = check("name", name);
		if (problem) {
			$("add-error").textContent = "Название — " + problem;
			return;
		}
		const template = $("add-template").value;
		const content = $("add-content").value.trim().replaceAll("\n", "<br>");
		if (content || $("add-content").required) {
			const issue = check("content", content);
			if (issue) {
				$("add-error").textContent = "Эффект — " + issue;
				return;
			}
		}
		const position = Number($("add-position").value);
		const prefix = group(template);
		const items = siblings(template);
		const id = prefix + " " + (++sequence);
		const row = SkillOrder.newRow(original[template], {
			name, code, copy: $("add-copy").checked,
			content,
			number: Math.max(0, ...items.map(k => Number(data[k].number) || 0)) + 1,
		});
		stageAddition(template, id, row, position);
		$("add-dialog").close();
		if (!row.content) $("field-content")?.focus();
	}

	function stageAddition(template, id, row, position) {
		const next = SkillOrder.insert(data, template, id, row);
		// Вставка не должна отменять более ранние перемещения в том же черновике.
		const active = new Set([...order, id]);
		const slots = SkillOrder.keys(next).filter(k => active.has(k));
		const nextOrder = order.slice();
		nextOrder.splice(slots.indexOf(id), 0, id);
		const arranged = SkillOrder.move(nextOrder, id, position);
		remember();
		drafts = {...drafts, [id]: {template, row}};
		order = arranged;
		data = next;
		$("query").value = "";
		$("group").value = "";
		rebuild(id);
	}

	// Сверяем привязки на странице, а при наличии правок показываем будущий порядок.
	function guideSection(groupName, pageKeys) {
		const belongs = k => groupName === "Role Traits" ? k.startsWith("RT ") : group(k) === groupName;
		const source = scoped ? view?.keys : SkillOrder.keys(original);
		if (!source || $("workspace").hidden) return {rows: [], warning: "База не загружена"};
		const keys = source.filter(belongs);
		const aligned = equal(keys, pageKeys);
		const shown = aligned ? order.filter(belongs) : pageKeys;
		const rows = shown.filter(k => data[k]).map(k => ({...forJob(data[k], code), key: k, label: displayKey(k)}));
		const warning = !aligned || rows.length !== shown.length ? "Состав раздела изменился. Обновите редактор." : "";
		return {rows, warning, writable: !warning && !scoped && keys.some(k => k !== groupName)};
	}

	function focusSkill(k) {
		if (!path || !buttons.has(k)) return false;
		onlyChanged = false;
		$("query").value = "";
		$("group").value = group(k);
		select(k);
		buttons.get(k).scrollIntoView({block: "nearest"});
		$("card").scrollIntoView({block: "nearest"});
		return true;
	}

	function renameFromGuide(k, name) {
		if (scoped || !order.includes(k) || SkillData.check("name", name)) return;
		remember();
		data[k] = {...data[k], name: SkillData.jobNameValue(baseline(k).name, code, name)};
		rebuild(k);
	}

	function syncOrder(groupName, keys) {
		if (scoped || code === "roles") return;
		const prefix = groupName;
		const expected = order.filter(k => group(k) === prefix);
		if (!equal([...keys].sort(), [...expected].sort())) throw Error("Список умений изменился");
		let i = 0;
		const next = order.map(k => group(k) === prefix ? keys[i++] : k);
		if (equal(order, next)) return;
		remember();
		order = next;
		rebuild(keys[0]);
	}

	function importSkill(groupName, item, position) {
		if (scoped) return;
		const template = SkillOrder.keys(original).find(k => group(k) === groupName && k !== groupName);
		const values = GuideDiff.imported(item, code);
		// Сайт принимает имя файла из CDN, а не адрес внешнего руководства.
		if (values.skill_icon?.startsWith("https://lds-img.finalfantasyxiv.com/")) {
			values.skill_icon = new URL(values.skill_icon).pathname.split("/").pop();
		}
		const row = SkillOrder.newRow(original[template], {code, name: item.name, content: values.content});
		for (const field of Object.keys(row)) {
			if (values[field] != null && typeof row[field] === "string") row[field] = values[field];
		}
		SkillOrder.validateNew(row, SkillData);
		const id = groupName + " " + (++sequence);
		stageAddition(template, id, row, Math.min(position, siblings(template).length));
		$("assets").open = true;
		$("field-content")?.focus();
	}

	function removeSkill() {
		const name = forJob(data[key], code).name;
		const warning = shared ? "\nОбщая база изменится для всех связанных профессий." : "";
		if (!confirm("Удалить «" + name + "» (" + displayKey(key) + ")?\n" + (code === "roles" ? "Остальные ключи сохранятся." : "Номера в разделе пересчитаются.") + " До сохранения можно отменить удаление." + warning)) return;
		remember();
		const i = order.indexOf(key);
		const items = siblings(key), pos = items.indexOf(key);
		order = order.filter(k => k !== key);
		if (drafts[key]) {
			drafts = {...drafts};
			delete drafts[key];
			delete data[key];
		} else data[key] = baseline(key);
		rebuild(items[pos + 1] || items[pos - 1] || order[i] || order.at(-1));
	}

	function rebuild(k) {
		layout = arrange();
		dirty.clear();
		for (const name of Object.keys(data)) {
			if (layout.changes.has(name) || !equal(original[name], data[name])) dirty.add(name);
		}
		if ($("group").value && $("group").value !== group(k)) $("group").value = "";
		if (!dirty.has(k)) onlyChanged = false;
		updateList();
		select(k);
		if (buttons.get(k).hidden) {
			$("query").value = "";
			filter();
		}
		buttons.get(k).scrollIntoView({block: "nearest"});
		reportChanges();
	}

	function reportChanges() {
		const removed = [...layout.changes.values()].filter(value => value === null).length;
		const added = Object.keys(drafts).length;
		const text = "Изменено умений · " + (dirty.size - removed - added) + (added ? " · Добавлено " + added : "") + (removed ? " · Удалено " + removed : "");
		status(dirty.size ? text : "Нет несохранённых правок", dirty.size ? "dirty" : "");
	}

	function updateButton(k) {
		const item = SkillData.previewForJob(forJob(data[k], code), code, original[k]);
		const button = buttons.get(k);
		const icon = getIconUrl(item.skill_icon);
		if (icon && button.firstChild.getAttribute("src") !== icon) button.firstChild.src = icon;
		if (!icon) button.firstChild.removeAttribute("src");
		const caption = code === "roles" ? roleLabel(k, item) : displayKey(k);
		const details = el("small", caption + (item.level ? " · Ур. " + item.level : ""));
		button.lastChild.replaceChildren(item.name || "Без названия", details);
		button.toggleAttribute("data-edited", dirty.has(k));
		const mark = GuideDiff.marker(pairsSE?.get(k), labels);
		if (mark) {
			button.dataset.se = mark.type;
			button.title = mark.title;
			button.setAttribute("aria-description", mark.title);
			const badge = el("b", mark.badge);
			badge.className = "se-badge";
			details.prepend(badge);
		} else {
			delete button.dataset.se;
			button.removeAttribute("title");
			button.removeAttribute("aria-description");
		}
		button.dataset.search = [displayKey(k), caption, item.name, item.content, item.level, item.classification].join(" ").toLowerCase();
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
		if (!scoped) $("add-skill").disabled = busy || !original || !SkillOrder.keys(original).some(k => group(k) !== k);
		$("reset").disabled = !key || equal(baseline(key), data?.[key]);
		$("undo").disabled = !past.length;
		$("redo").disabled = !future.length;
		if (!scoped) $("download").disabled = busy || !data;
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
			radio.name = prefix + "radius_img";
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
		toggle.id = prefix + "use-mp";
		toggle.type = "checkbox";
		toggle.checked = value !== undefined;
		label.append(toggle, "Стоимость MP");
		input.id = prefix + "field-cost";
		input.setAttribute("aria-label", "Значение MP");
		input.value = value ?? baseline(key).cost ?? "-";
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
		const personal = typeof data[key][field] === "object" || (field === "name" && (code === "MIN" || code === "BTN"));
		const label = el("label", labels[field] + (personal ? " · " + code : ""));
		const input = el(field === "content" ? "textarea" : "input");
		input.id = prefix + "field-" + field;
		if (field === "content") {
			label.className = "full";
			input.rows = 5;
			input.placeholder = "Каждая новая строка станет переносом в карточке";
		}
		if (["name", "classification", "requires"].includes(field)) label.className = "wide";
		if (["level", "number"].includes(field)) input.inputMode = "numeric";
		if (field === "eorzeadb") input.placeholder = "https://eu.finalfantasyxiv.com/…";
		if (["classification", "cast", "recast", "range", "radius", "job_class_01", "job_class_02", "job_class_03", "cost"].includes(field)) {
			const choices = el("datalist");
			choices.id = prefix + "options-" + field;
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
			if (field === "skill_icon") {
				const base = (CONFIG.SITE.PUBLIC_CDN || CONFIG.SITE.CDN).replace(/\/+$/, "") + "/" + CONFIG.CDN.ICONS + "/";
				if (text.startsWith(base)) text = input.value = text.slice(base.length);
			}
			if (field === "content") {
				const old = forJob(baseline(key), code).content;
				text = text === plain(old) ? old : text.replaceAll("\n", old?.match(/<br\s*\/?>/i)?.[0] || "<br>");
			}
			if (field === "name") row.name = SkillData.jobNameValue(baseline(key).name, code, text);
			else if (typeof row[field] === "object") row[field][code] = text;
			else if (field === "eorzeadb" && !text && !Object.hasOwn(baseline(key), field)) delete row[field];
			else row[field] = text;
			if (equal(row, data[key])) return;
			if (!typing) remember();
			typing = true;
			apply(row);
		};
	}

	function setFlags(value) {
		flags = value;
		if (path && !$("workspace").hidden) preview();
	}

	function setGuide(snapshot, reviews, onReview, onPageChange) {
		updateGuidePage = onPageChange;
		snapshotSE = snapshot;
		reviewsSE = reviews;
		reviewEffect = onReview;
		if (!$("workspace").hidden) {
			matchGuide();
			for (const k of buttons.keys()) updateButton(k);
			preview();
		}
	}

	const guideRow = (row, k) => SkillData.guideForJob(row, code, original[k]);

	function matchGuide() {
		pairsSE = snapshotSE && GuideDiff.indexByKey(order, data, snapshotSE.tables, reviewsSE, guideRow);
	}

	function select(k) {
		buttons.get(key)?.removeAttribute("aria-current");
		key = k;
		buttons.get(k).setAttribute("aria-current", "true");
		$("fields").replaceChildren();
		$("links").replaceChildren();
		$("key").textContent = displayKey(k) + (drafts[k] ? " · новое" : "");
		positionControls();
		const item = forJob(data[k], code);
		for (const field of Object.keys(labels)) {
			if (field === "radius_img" && item.radius_img) areaPicker(item.radius_img);
			else if (field === "cost" && !craft && SkillData.supportsMP(item)) {
				if (item.cost !== undefined || baseline(key).cost !== undefined ||
					(group(key) === "PVE Skill" && Object.keys(original).some(k => group(k) === group(key) && original[k].cost))) {
					mpField(item.cost);
				}
			} else if (typeof item[field] === "string" || field === "eorzeadb") fieldInput(field, item[field]);
		}
		filter();
		controls();
		preview();
	}

	function snapshot() {
		// Строки заменяются целиком, поэтому в истории достаточно хранить ссылки на них.
		return {key, order, drafts, data: {...data}};
	}

	function remember() {
		past.push(snapshot());
		if (past.length > 200) past.shift();
		future.length = 0;
	}

	function apply(row, redraw = false) {
		const resort = code === "BLU" && data[key].number !== row.number;
		const rematch = snapshotSE && ["name", "level", "skill_icon"].some(field => data[key][field] !== row[field]);
		data[key] = row;
		if (equal(baseline(key), row) && !layout.changes.has(key)) dirty.delete(key);
		else dirty.add(key);
		if (resort) {
			layout = arrange();
			updateList();
			buttons.get(key).setAttribute("aria-current", "true");
			positionControls();
		} else if (rematch) {
			matchGuide();
			for (const k of buttons.keys()) updateButton(k);
		} else {
			const pair = pairsSE?.get(key);
			if (pair?.b) GuideDiff.updateFields(pair, guideRow(row, key), reviewsSE);
			updateButton(key);
		}
		if (redraw) select(key);
		else {
			filter();
			controls();
			preview();
		}
		reportChanges();
	}

	function move(from, to) {
		to.push(snapshot());
		const change = from.pop();
		data = change.data;
		drafts = change.drafts;
		order = change.order;
		rebuild(change.key);
	}

	function preview() {
		const item = forJob(data[key], code);
		const prev = forJob(baseline(key), code);
		if (code === "roles") {
			$("key").textContent = roleLabel(key, item) + " · " + displayKey(key);
			if (view) $("shared").textContent = "Изменения затронут страницы " + view.usage.get(key).join(", ") + ".";
		}
		let error = "";
		for (const [field, value] of Object.entries(item)) {
			if (typeof value !== "string") continue;
			const issue = check(field, value);
			const invalid = issue && (drafts[key] || prev[field] !== value);
			if (issue && !invalid) error ||= labels[field] + " — проверьте исходное значение";
			$("field-" + field)?.toggleAttribute("aria-invalid", Boolean(invalid));
			if (invalid) {
				error = labels[field] + " — " + issue;
				if (["eorzeadb", "skill_icon"].includes(field)) $("assets").open = true;
			}
		}
		$("error").textContent = error;

		// В черновике используем будущие ключи, в общей базе — порядок выбранной профессии.
		const job = JOBS[view?.code || code];
		const target = displayKey(key);
		const rows = layout.changes.size ? arrange().output : data;
		const groups = job && Object.values(SiteCore.groupSkills(rows, job.role, view?.code || code)).flat();
		const section = groups?.find(g => g.items.some(s => s.key === target)) ||
			{attribute: "db-role-action", items: []};
		const skill = section.items.find(s => s.key === target) ||
			{...item, ordinal: String(siblings(key).indexOf(key) + 1).padStart(2, "0"), key: target};
		const shown = SkillData.previewForJob(skill, code, original[key]);
		$("title").textContent = shown.name || "Без названия";
		const url = getIconUrl(shown.skill_icon);
		if (url && $("icon").getAttribute("src") !== url) $("icon").src = url;
		if (!url) $("icon").removeAttribute("src");

		const article = SiteCore.card(shown, section, (previous, css) => {
			const link = el("a");
			link.className = css;
			link.append(SiteCore.skillIcon(previous), previous.name);
			const source = order.find(k => displayKey(k) === previous.key);
			if (source) {
				link.href = "#";
				link.onclick = event => { event.preventDefault(); focusSkill(source); };
			}
			return link;
		});
		article.removeAttribute("id");
		if (shown.name !== skill.name) article.querySelector(".identity h3").title = "В базе «" + skill.name + "»";
		if (shown.skill_icon !== skill.skill_icon) article.querySelector(".identity .badge").title = "В превью показана иконка Botanist";
		const status = SiteCore.skillStatus(flags, target) || (skill.updated && "update");
		SiteCore.markSkill({row: article, status});
		for (const link of article.querySelectorAll(".quest")) {
			link.target = "_blank";
			link.rel = "noopener";
		}
		$("card").replaceChildren(article);
		renderGuidePreview($("se-preview"), snapshotSE, pairsSE?.get(key), shown, article, reviewEffect);
	}

	async function pick() {
		$("picker").showModal();
		$("icon-query").value = "";
		$("icon-query").focus();
		$("tiles").replaceChildren(el("p", "Загружаю каталог…"));
		if (!catalog) {
			try {
				const result = await SiteCore.loadJSON(cdnUrl(CONFIG.CDN.SEARCH));
				catalog = result.flatMap(({job, skills}) => skills.map(s => ({...s, job})));
			} catch {
				$("tiles").replaceChildren(el("p", "Каталог недоступен. Укажите имя PNG или путь /Assets/images/… в поле иконки."));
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
				input.value = entry.icon;
				input.dispatchEvent(new Event("input"));
				$("picker").close();
			};
			tiles.append(tile);
		}
		if (!matches.length) tiles.append(el("p", "Ничего не найдено"));
		if (matches.length > 100) tiles.append(el("p", "Показаны первые 100 иконок. Уточните поиск."));
		tiles.scrollTop = 0;
	}

	function lock(value) {
		$("workspace").inert = busy = value;
		controls();
	}

	async function orderRequest(action, extra = {}) {
		const response = await fetch("/__dev/skills/" + action, {
			method: "POST", headers: {"Content-Type": "application/json", "If-Match": tag, "X-DevTools": "skills"},
			body: JSON.stringify({code, data, order, ...extra,
				additions: Object.fromEntries(Object.entries(drafts).map(([id, draft]) => [id, draft.template])),
			}),
		});
		if (!response.ok) throw Error(response.status === 404 ? "Перезапустите сервер DEVTools через Start.cmd" : await response.text());
		return response;
	}

	function replacements() {
		return Object.fromEntries([...$("replacements").querySelectorAll("select")].map(input => [input.dataset.key, input.value]));
	}

	function checkReplacements() {
		$("confirm").disabled = Object.values(replacements()).some(value => !value);
	}

	async function review() {
		if (busy || !dirty.size) return;
		try { SkillData.checkNumbers(arrange().output); }
		catch (error) { status(error.message, "error"); return; }
		for (const k of dirty) {
			try {
				if (drafts[k]) SkillOrder.validateNew(data[k], SkillData);
				else SkillData.validate({[k]: data[k]}, {[k]: original[k]}, path.split("/").pop());
			} catch (error) {
				if (scoped) {
					$("group").value = group(k);
					$("query").value = "";
				}
				select(k);
				status(displayKey(k) + " · " + error.message, "error");
				return;
			}
		}
		$("destination").textContent = path + (shared ? " · Общая база" : "");
		$("replacements").replaceChildren();
		$("plan-files").hidden = true;
		$("confirm").disabled = false;
		plan = null;
		if (layout.changes.size) {
			lock(true);
			try {
				plan = await (await orderRequest("plan")).json();
				$("plan-files").hidden = false;
				$("plan-files").querySelector("summary").textContent = "Файлов к записи · " + plan.files.length;
				$("paths").textContent = plan.files.join("\n");
				for (const k of plan.missing) {
					const label = el("label", "Вместо «" + forJob(original[k], code).name + "» в комбо");
					const input = el("select");
					input.dataset.key = k;
					input.add(new Option("Выбери замену…", ""));
					for (const other of siblings(k)) {
						input.add(new Option(displayKey(other) + " · " + forJob(data[other], code).name, other));
					}
					if (input.options.length === 1) label.append(el("small", "Нет замены. Отмени удаление или измени комбо."));
					input.onchange = checkReplacements;
					label.append(input);
					$("replacements").append(label);
				}
				checkReplacements();
			} catch (error) {
				status(error.message, "error");
				return;
			} finally { lock(false); }
		}
		$("changes").replaceChildren();
		for (const k of dirty) {
			const before = drafts[k] ? {} : forJob(original[k], code), after = forJob(data[k], code);
			const section = el("section");
			const target = layout.changes.get(k);
			if (target === null) {
				section.append(el("del", "Удалить · " + k + " · " + before.name));
				$("changes").prepend(section);
				continue;
			}
			const caption = drafts[k] ? "Добавить · " + target : k + (target ? (scoped ? " · " : " → ") + target : "");
			section.append(el("strong", caption + " · " + after.name));
			if (view && !equal(before, after)) section.append(el("p", "Изменения на страницах " + view.usage.get(k).join(", ")));
			for (const [field, title] of Object.entries(labels)) {
				if (before[field] === after[field]) continue;
				if (drafts[k]) {
					section.append(el("p", title), el("ins", "+ " + plain(after[field])));
					continue;
				}
				section.append(el("p", field === "cost" && !craft ? "Стоимость MP" : title), el("del", "− " + (plain(before[field]) || "—")), el("ins", "+ " + (plain(after[field]) || "—")));
			}
			$("changes").append(section);
		}
		$("review").showModal();
		$("changes").scrollTop = 0;
		$("cancel").focus();
	}

	async function save() {
		if (busy || !dirty.size || $("confirm").disabled) return;
		$("review").close();
		lock(true);
		status("Сохраняю…");
		try {
			const changedOrder = layout.changes.size > 0;
			const response = changedOrder
				? await orderRequest("save", {token: plan.token, replacements: replacements()})
				: await fetch(path, {
					method: "PUT", headers: {"Content-Type": "application/json", "If-Match": tag, "X-DevTools": "skills"},
					body: serialize(data, source),
				});
			if (!response.ok) throw Error(await response.text() || "Ошибка записи · HTTP " + response.status);
			tag = response.headers.get("ETag");
			if (changedOrder) {
				if (snapshotSE) {
					const {local} = await response.json();
					if (local) updateGuidePage(local);
				}
				key = displayKey(key);
				data = arrange().output;
				order = SkillOrder.keys(data);
				past.length = future.length = 0;
			}
			original = structuredClone(data);
			drafts = {};
			onlyChanged = false;
			rebuild(key);
			status("Сохранено · Предыдущая версия в разделе «Копии»", "ok");
		} catch (error) {
			status(error.message, "error");
		} finally { lock(false); }
	}

	$("query").oninput = filter;
	$("group").onchange = () => {
		filter();
		if (!scoped || !buttons.get(key).hidden) return;
		const next = order.find(k => !buttons.get(k).hidden);
		if (next) select(next);
	};
	$("changed").onclick = () => {
		onlyChanged = !onlyChanged;
		if (scoped && onlyChanged) {
			$("query").value = "";
			$("group").value = "";
		}
		$("group").onchange();
		controls();
	};
	$("undo").onclick = () => move(past, future);
	$("redo").onclick = () => move(future, past);
	$("reset").onclick = () => { remember(); apply(baseline(key), true); };
	$("close").onclick = () => $("picker").close();
	$("icon-query").oninput = showIcons;
	$("save").onclick = review;
	$("cancel").onclick = () => $("review").close();
	$("confirm").onclick = save;
	if (!scoped) {
		$("add-skill").onclick = startAdding;
		$("add-group").onchange = chooseTemplate;
		$("add-template").onchange = updateEffectHint;
		$("add-cancel").onclick = () => $("add-dialog").close();
		$("add-form").onsubmit = insertSkill;
		$("up").onclick = () => relocate(key, siblings(key).indexOf(key) - 1);
		$("down").onclick = () => relocate(key, siblings(key).indexOf(key) + 1);
		$("position").onchange = () => relocate(key, Number($("position").value));
		$("delete-skill").onclick = removeSkill;
		$("download").onclick = () => {
			const link = el("a");
			link.href = URL.createObjectURL(new Blob([serialize(arrange().output, source)], {type: "application/json"}));
			link.download = path.split("/").pop();
			link.click();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		};
	}
	return {
		open, clear, setFlags, setGuide, guideSection, focusSkill, syncOrder, renameFromGuide, importSkill, removeSkill,
		get dirty() { return dirty.size > 0; },
		get busy() { return busy; },
	};
}
