"use strict";

function createGuideComparison(main, roles) {
	const $ = id => document.getElementById("guide-" + id);
	const dialog = $("dialog"), content = $("content");
	const groups = {
		Action: "Классовые умения", "Specialist Actions": "Умения специалиста", Traits: "Пассивные умения",
		"Gatherer Role": "Ролевые умения собирателей", "Gatherer Traits": "Пассивные умения",
		"PVE Skill": "Активные умения · PvE", "Role Action": "Ролевые умения · PvE",
		Trait: "Пассивные умения", "Role Traits": "Ролевые пассивные умения",
		"PVP Skill": "Умения · PvP", "PVP Skill LB": "Limit Break · PvP",
		"PVP Actions": "Общие умения · PvP", "PVP Role Action": "Ролевые умения · PvP",
	};
	const labels = {...SkillData.labels, owners: "Классы и роли", numbers: "Числа в эффекте"};
	const kinds = {same: "На месте", move: "Перенос", shift: "Сдвиг", review: "Проверить пару", add: "Только на FFXIV Lodestone", remove: "Только у нас"};
	const sharedWarning = () => {
		const file = JOBS[code]?.shared;
		const jobs = file && Object.keys(JOBS).filter(id => JOBS[id].shared === file);
		return jobs?.length > 1 ? "\nОбщий раздел изменится у " + jobs.join(", ") + "." : "";
	};
	const date = guideDate;
	const el = (tag, text, cls) => {
		const node = document.createElement(tag);
		if (text != null) node.textContent = text;
		if (cls) node.className = cls;
		return node;
	};
	const button = (label, action) => {
		const node = el("button", label);
		node.type = "button";
		node.onclick = action;
		return node;
	};
	let code, result, history, loading = false;
	function status(text, error = false) {
		$("status").textContent = text;
		$("status").toggleAttribute("data-error", error);
	}
	function nameCell(item, position) {
		const box = el("span", null, "guide-name");
		if (!item) return el("span", "—");
		const icon = new Image(32, 32);
		icon.alt = "";
		icon.loading = "lazy";
		icon.src = guideIcon(item.skill_icon);
		box.append(el("b", String(position).padStart(2, "0")), icon, el("span", item.name));
		box.title = item.label || item.name;
		return box;
	}

	function valueCell(value) {
		return el("span", String(value || "—").replace(/<br\s*\/?>/gi, "\n"));
	}

	function detail(row, section) {
		const {a, b, fields, kind, to} = row;
		const {group, editor, writable, warning, rows} = section;
		const box = el("div", null, "guide-detail");
		const listed = ["name", "level", "job_icon", "owners", "classification", "cast", "recast",
			"cost", "range", "radius", "radius_img", "content"];
		for (const field of listed) {
			const shape = field === "radius_img";
			if (!a?.[field] && !b?.[field] && !(shape && (a?.shape || b?.shape))) continue;
			const line = el("div", null, "guide-grid");
			const highlight = field === "content" && fields.includes("numbers");
			if (fields.includes(field) || highlight) line.classList.add("different");
			const value = item => shape ? guideShape(item) : valueCell(item?.[field]);
			const left = value(a), right = value(b);
			if (highlight || (field === "content" && fields.includes("content"))) {
				highlightGuideNumbers(left, right, a.content, b.content);
			}
			line.append(left, el("small", labels[field]), right);
			box.append(line);
		}
		if (kind === "review") box.append(el("p", "Возможное переименование или дубликат. Проверь обе записи вручную.", "guide-warning"));
		if (kind === "move" || kind === "add") {
			const prior = rows.find(other => other.to === to - 1);
			box.append(el("p", prior ? "На сайте FFXIV Lodestone после «" + prior.b.name + "»" : "На сайте FFXIV Lodestone в начале раздела", "guide-warning"));
		}
		if (history || warning) return box;
		const actions = el("div", null, "actions");
		if (a) actions.append(button("Открыть в редакторе · " + a.label, () => {
			dialog.close();
			editor.focusSkill(a.key);
		}));
		if (row.review) actions.append(guideReviewButton(row, reviewEffect));
		if (row.suspect && !GuideDiff.shared(group) && a && b && !SkillData.check("name", b.name)) {
			actions.append(button("Взять название из FFXIV Lodestone", () => {
				if (!confirm("Переименовать «" + a.name + "» в «" + b.name + "» в черновике? Остальные поля сохранятся." + (JOBS[code]?.role === "Craft" ? sharedWarning() : ""))) return;
				editor.renameFromGuide(a.key, b.name);
				render();
				$("note").textContent = "Название изменено в черновике. Проверь оставшиеся строки раздела.";
			}));
		}
		if (writable && kind === "add") actions.append(button("Добавить в черновик · №" + to, () => {
			if (!confirm("Добавить «" + b.name + "» с английским описанием? Перед сохранением проверь перевод, класс, иконку и форму области." + sharedWarning())) return;
			try {
				editor.importSkill(group, b, to - 1);
				dialog.close();
			} catch (error) { status(error.message, true); }
		}));
		if (writable && kind === "remove") actions.append(button("Убрать из черновика", () => {
			dialog.close();
			editor.focusSkill(a.key);
			editor.removeSkill();
		}));
		box.append(actions);
		return box;
	}

	function rowView(row, section) {
		const {a, b, kind, fields, from, to} = row;
		const node = el("details", null, "guide-row");
		node.dataset.kind = kind === "same" && fields.length ? "change" : kind;
		const summary = el("summary", null, "guide-grid");
		const steps = from && to && from !== to ? " · " + from + " → " + to : "";
		const label = history && kind === "remove" ? "Убрано из FFXIV Lodestone" : history && kind === "add" ? "Добавлено в FFXIV Lodestone" : kinds[kind];
		const state = el("span", [label + steps, ...fields.map(k => labels[k] || k)].join(" · "), "guide-state");
		if (row.reviewed) state.append(" · ✓ Эффект проверен");
		summary.append(nameCell(a, from), state, nameCell(b, to));
		node.append(summary);
		node.ontoggle = () => {
			if (node.open && node.children.length === 1) node.append(detail(row, section));
		};
		return node;
	}

	function buildSections() {
		const {snapshot, local, previous} = result;
		const before = history ? previous.tables : local;
		const sections = [];
		for (const group of new Set([...Object.keys(snapshot.tables), ...Object.keys(before)])) {
			const editor = GuideDiff.shared(group) ? roles : main;
			const source = history ? {rows: before[group] || []} : editor.guideSection(group, local[group] || []);
			const remote = snapshot.tables[group];
			const missing = !remote || !before[group];
			const warning = source.warning || (missing && !history ? "Целиком отсутствует раздел. Сверь исходные таблицы вручную." : "");
			const rows = GuideDiff.compare(source.rows, remote || [], history, group, result.reviews);
			if (warning && (missing || !source.rows.length)) {
				for (const row of rows) row.kind = "review";
			}
			const writable = source.writable && !warning && !rows.some(r => r.kind === "review");
			sections.push({group, editor, writable, rows, warning, count: source.rows.length, target: remote?.length || 0});
		}
		return sections;
	}

	function render() {
		const {snapshot, previous} = result;
		$("date").textContent = (history ? date(previous) + " → " : result.saved ? "Сохранённый снимок · " : "Загружено с FFXIV Lodestone · ") + date(snapshot);
		$("db").setAttribute("aria-pressed", String(!history));
		$("history").setAttribute("aria-pressed", String(history));
		$("history").disabled = !previous;
		$("note").textContent = history ? "Сравнение двух английских версий. Снимок меняется только по кнопке."
			: "Нажми строку для подробностей. Числа в эффекте требуют ручной проверки. Правки попадут в черновик.";
		const sections = buildSections();
		const rows = sections.flatMap(s => s.rows);
		const count = kind => rows.filter(r => r.kind === kind).length;
		const warnings = sections.filter(s => s.warning).length;
		status(["Переносов " + count("move"), "сдвигов " + count("shift"), (history ? "добавлено " : "только на FFXIV Lodestone ") + count("add"),
			(history ? "убрано " : "только у нас ") + count("remove"), "спорных пар " + count("review"),
			"различий в полях у " + rows.filter(r => r.fields.length).length + " умений",
			...(warnings ? ["неполных разделов " + warnings] : [])].join(" · "), warnings > 0);
		const filter = $("filter").value, term = $("query").value.trim().toLowerCase();
		content.replaceChildren();
		for (const section of sections) {
			const {group, editor, writable, rows, warning, count, target} = section;
			const visible = rows.filter(r => (filter === "all" || r.kind !== "same" || (filter === "changes" && r.fields.length))
				&& [r.a?.name, r.b?.name, r.a?.label, group].join(" ").toLowerCase().includes(term));
			if (!visible.length && !warning) continue;
			const area = el("section", null, "guide-group");
			const head = el("div", null, "bar guide-heading");
			head.append(el("h3", (groups[group] || group) + " · " + count + " / " + target));
			const moved = rows.some(r => r.kind === "move");
			const complete = rows.every(r => r.a && r.b);
			if (writable && moved && complete) head.append(button("Применить порядок FFXIV Lodestone", () => {
				if (!confirm("Переставить все строки раздела «" + (groups[group] || group) + "» в порядке, указанном на FFXIV Lodestone? Перевод сохранится." + sharedWarning())) return;
				editor.syncOrder(group, rows.map(r => r.a.key));
				render();
				$("note").textContent = "Порядок в черновике обновлён. Закрой сверку и нажми «" + (editor === roles ? "Сохранить ролевые умения" : "Сохранить в DB") + "».";
			}));
			area.append(head);
			const note = warning || (!history && rows.some(r => r.kind === "review") ? "Есть спорные пары. Проверь названия, уровни и эффекты в редакторе. Синхронизация этого раздела приостановлена."
				: !history && GuideDiff.shared(group) ? "Порядок общих умений определяет ядро сайта. Параметры можно изменить в редакторе ролевых умений."
				: writable && !complete ? "Сначала проверь лишние и недостающие записи. Когда состав совпадёт, можно применить порядок FFXIV Lodestone." : "");
			if (note) area.append(el("p", note, "guide-warning"));
			const cols = el("div", null, "guide-grid guide-cols");
			cols.append(el("span", history ? "Предыдущий снимок FFXIV Lodestone" : "Наша DB · черновик"), el("span", "Различия"), el("span", "FFXIV Lodestone"));
			area.append(cols, ...visible.map(row => rowView(row, section)));
			content.append(area);
		}
		if (!content.children.length) content.append(el("p", "По этому фильтру различий не найдено.", "guide-warning"));
	}

	const previews = ["", "role-"].map((prefix, index) => {
		const node = id => document.getElementById(prefix + "se-" + id);
		const show = node("show");
		show.onclick = () => request("refresh");
		return {editor: index ? roles : main, box: node("load"), status: node("status"), show};
	});

	function showComparison() {
		const ready = Boolean(result?.snapshot);
		$("tools").hidden = $("footer").hidden = $("link").hidden = !ready;
		$("remember").disabled = !result?.token;
		$("reload").textContent = ready ? "Обновить с FFXIV Lodestone" : "Загрузить с FFXIV Lodestone";
		content.replaceChildren();
		if (!ready) {
			$("date").textContent = "";
			status("Снимка пока нет. Нажми «Загрузить с FFXIV Lodestone», чтобы получить таблицы этой профессии.");
			return;
		}
		$("link").href = result.snapshot.url;
		history = false;
		render();
		if (!result.token && !result.saved) $("note").textContent = "Не все таблицы FFXIV Lodestone найдены. Сохранение снимка отключено для защиты эталона.";
	}

	function reviewEffect(pair) {
		return request("review", {review: pair.review, checked: !pair.reviewed});
	}

	async function request(action, decision) {
		if (loading || main.busy || roles.busy) return;
		const save = action === "save";
		if (save && (!result?.token || (result.previous && !confirm("Заменить предыдущий английский снимок этой профессии текущим?")))) return;
		const message = decision ? "Сохраняю отметку…" : save ? "Сохраняю снимок…"
			: action === "local" ? "Проверяю локальный снимок…" : "Загружаю таблицы с сайта FFXIV Lodestone…";
		const job = document.getElementById("job");
		const locked = job.disabled;
		job.disabled = $("open").disabled = loading = true;
		$("close").disabled = $("reload").disabled = $("remember").disabled = true;
		$("tools").inert = content.inert = true;
		for (const {show, status} of previews) {
			show.disabled = true;
			status.textContent = message;
		}
		status(message);
		try {
			const headers = {"X-DevTools": "skills"};
			if (save) headers["If-Match"] = result.token;
			const url = "/__dev/skills/guide/" + code + (save ? "" : "/" + action);
			if (decision) headers["Content-Type"] = "application/json";
			const response = await fetch(url, {
				method: save || decision ? "POST" : "GET", headers, cache: "no-store",
				body: decision ? JSON.stringify(decision) : undefined,
			});
			if (!response.ok) throw Error([403, 404].includes(response.status) ? "Перезапусти сервер через Start.cmd" : await response.text());
			if (save) {
				result = {...result, previous: null, saved: true, token: null};
			} else {
				const responseData = await response.json();
				result = decision ? {...result, reviews: responseData.reviews} : responseData;
				for (const {editor, box, status} of previews) {
					box.hidden = Boolean(result.snapshot);
					status.textContent = result.snapshot ? "" : "Локального снимка пока нет.";
					editor.setGuide(result.snapshot, result.reviews, reviewEffect, local => { result.local = local; });
				}
			}
			if (dialog.open) {
				const scroll = content.scrollTop;
				showComparison();
				if (decision) content.scrollTop = scroll;
			}
			if (save) status("Снимок FFXIV Lodestone сохранён. Локальная DB не менялась.");
		} catch (error) {
			status(error.message, true);
			if (decision && !dialog.open) window.alert(error.message);
			for (const preview of previews) preview.status.textContent = error.message;
		} finally {
			loading = $("close").disabled = $("reload").disabled = false;
			$("tools").inert = content.inert = false;
			$("remember").disabled = !result?.token;
			job.disabled = $("open").disabled = locked;
			for (const {show} of previews) show.disabled = false;
		}
	}

	$("dialog").oncancel = event => { if (loading) event.preventDefault(); };
	$("open").onclick = () => {
		if (loading || main.busy || roles.busy) return;
		$("title").textContent = "Сверка с FFXIV Lodestone · " + code;
		$("date").textContent = $("query").value = "";
		$("filter").value = "all";
		dialog.showModal();
		showComparison();
	};
	$("reload").onclick = () => request("refresh");
	$("remember").onclick = () => request("save");
	$("close").onclick = () => dialog.close();
	$("filter").onchange = $("query").oninput = render;
	$("db").onclick = () => { history = false; render(); };
	$("history").onclick = () => { history = true; render(); };
	return id => {
		code = id;
		result = null;
		$("open").hidden = !["Tank", "Healer", "MeleeDPS", "PhysicalDPS", "MagicalDPS", "Craft", "Gathering"].includes(JOBS[id]?.role);
		for (const {box, status} of previews) {
			box.hidden = $("open").hidden;
			status.textContent = "";
		}
		if (!$("open").hidden) return request("local");
	};
}
