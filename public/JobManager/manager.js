"use strict";

(() => {
	const $ = id => document.getElementById(id);
	const make = (tag, text) => {
		const el = document.createElement(tag);
		if (text) el.textContent = text;
		return el;
	};
	const features = ["pve", "pvp", "combo", "hud"];
	const fields = ["code", "label", "role", "slug", "description"];
	const peaceful = role => ["Craft", "Gathering"].includes(role);
	const icon = code => "/Assets/images/DoWDoM/Job/" + code + ".png";
	const placeholder = "/Assets/images/icon/icon-32x32.png";
	let jobs = [], roles, version, current, initial, dirty = false, busy = false, request, autoName;
	const setJob = createJobPicker($("job"), code => {
		const next = jobs.find(job => job.code === code);
		if (!next || next === current || busy || !discard()) return;
		$("query").value = $("filter").value = "";
		select(next);
		$("list").querySelector("[aria-current]")?.scrollIntoView({block: "nearest"});
	}, {entries: () => jobs});

	function status(text, kind = "") {
		$("status").textContent = text;
		$("status").dataset.kind = kind;
	}

	async function api(path, data) {
		const response = await fetch("/__dev/jobs" + path, data ? {
			method: "POST", headers: {"X-DevTools": "jobs", "Content-Type": "application/json"}, body: JSON.stringify(data),
		} : {cache: "no-store"});
		if (!response.ok) throw Error(response.status === 404 ? "Перезапустите сервер DEVTools через Start.cmd" : await response.text());
		return response.json();
	}

	function lock(value) {
		busy = $("workspace").inert = $("reload").disabled = value;
		$("job").disabled = $("new").disabled = busy || !jobs.length;
	}

	function list() {
		const filter = $("filter").value, term = $("query").value.toLowerCase().trim();
		const buttons = [];
		for (const job of jobs) {
			if (filter && job.role !== filter) continue;
			if (![job.code, job.label, roles[job.role]].join(" ").toLowerCase().includes(term)) continue;
			const button = make("button"), name = make("span", job.label), img = new Image(34, 34);
			img.alt = "";
			img.onerror = () => { img.onerror = null; img.src = placeholder; };
			img.src = icon(job.code);
			name.append(make("small", job.code + " · " + roles[job.role]));
			button.append(img, name);
			if (current === job) button.setAttribute("aria-current", "true");
			button.onclick = () => { if (current !== job && discard()) select(job); };
			buttons.push(button);
		}
		$("total").textContent = buttons.length;
		$("list").replaceChildren(...(buttons.length ? buttons : [make("p", "Ничего не найдено")]));
	}

	function values() {
		const job = Object.fromEntries(fields.map(id => [id, $(id).value]));
		for (const id of features) job[id] = $(id).checked;
		job.links = [...$("quests").querySelectorAll("input")].map(input => input.value.trim());
		job.pveCount = Number($("pveCount").value);
		job.pvpCount = Number($("pvpCount").value);
		return job;
	}

	function update() {
		const craft = peaceful($("role").value);
		const special = current && !current.tabs;
		if (craft) {
			$("pve").checked = true;
			$("pvp").checked = false;
		}
		const pve = $("pve").checked;
		$("pve").disabled = true;
		$("pve").title = "Ядру нужны активные умения PvE";
		$("pvp").disabled = !!current && (!current.hasPve || !current.hasPvp) || craft;
		$("hud").disabled = $("combo").disabled = !!special || craft || !pve;
		if (craft || !pve) $("hud").checked = $("combo").checked = false;
		$("pveCount").disabled = !pve || !!current;
		$("pvpCount").disabled = !$("pvp").checked || !!current;
		$("note").textContent = special ? "У этой страницы особая структура. Набор разделов сохранится."
			: current ? "Отключённые Combo и HUD останутся на диске. Скрытые вкладки сохранят умения."
			: "Укажи число строк для редактора умений. После создания заполни их через раздел «Умения».";
		const job = values();
		$("title").textContent = job.label || "Новая профессия";
		$("subtitle").textContent = (job.code || "—") + " · " + roles[job.role];
		$("paths").textContent = current ? "Page/" + job.code + ".html · " + current.skills
			: "Page/" + (job.code || "…") + ".html · DB/Skills/" + (craft ? "" : job.role + "/") + (job.slug || "…") + ".json";
		dirty = JSON.stringify(job) !== initial;
		$("review").disabled = !dirty;
		status(dirty ? "Есть несохранённые изменения" : current ? "Открыта страница профессии" : "Заполни данные новой профессии", dirty ? "dirty" : "");
	}

	function select(job) {
		current = job;
		setJob(job?.code || "");
		$("job-file").textContent = job ? "/Page/" + job.code + ".html" : "Новая профессия";
		autoName = !job;
		$("role").querySelector('[value="LimitedJob"]').disabled = !job;
		const data = job || {role: "Tank", pve: true, pvp: true, links: [""]};
		for (const id of fields) $(id).value = data[id] || "";
		for (const id of features) $(id).checked = !!data[id];
		$("slug").disabled = $("role").disabled = $("code").disabled = !!job;
		$("counts").hidden = !!job;
		$("pveCount").value = 3;
		$("pvpCount").value = 1;
		$("links").hidden = !job;
		$("icon").onerror = () => { $("icon").onerror = null; $("icon").src = placeholder; };
		$("icon").src = job ? icon(job.code) : "../Shared/jobs.svg";
		if (job) {
			$("page").href = "/Page/" + job.code;
			$("skills").href = "/SkillEditor?job=" + job.code;
		}
		$("quests").replaceChildren();
		data.links.forEach((value, i) => {
			const label = make("label", i ? "Задание требуемого класса" : "Стартовое задание");
			const input = make("input");
			input.placeholder = "https://eu.finalfantasyxiv.com/…";
			input.value = value;
			input.required = !!value;
			label.append(input);
			$("quests").append(label);
		});
		initial = JSON.stringify(values());
		update();
		list();
	}

	async function load(code) {
		lock(true);
		try {
			({jobs, roles, version} = await api(""));
			$("role").replaceChildren();
			$("filter").replaceChildren(new Option("Все роли", ""));
			for (const [id, name] of Object.entries(roles)) {
				$("role").add(new Option(name, id));
				$("filter").add(new Option(name, id));
			}
			$("query").value = "";
			$("workspace").hidden = false;
			select(jobs.find(job => job.code === code) || jobs[0]);
			return true;
		} catch (error) {
			status(error.message, "error");
			return false;
		} finally { lock(false); }
	}

	function discard() {
		return !dirty || confirm("Закрыть форму без сохранения изменений?");
	}
	$("new").onclick = () => { if (discard()) { select(null); $("code").focus(); } };
	$("reload").onclick = () => { if (discard()) load(current?.code); };
	$("query").oninput = $("filter").onchange = list;
	$("reset").onclick = () => { if (discard()) select(current); };
	$("form").oninput = event => {
		if (event.target === $("code")) $("code").value = $("code").value.toUpperCase();
		if (event.target === $("slug")) autoName = !$("slug").value;
		if (event.target === $("label") && autoName) $("slug").value = $("label").value.replace(/[^a-z0-9]/gi, "");
		update();
	};
	$("form").onsubmit = async event => {
		event.preventDefault();
		if (!dirty || busy) return;
		lock(true);
		try {
			request = {version, job: values(), create: !current};
			const plan = await api("/plan", request);
			request.token = plan.token;
			$("question").textContent = (current ? "Обновить " : "Создать ") + request.job.label + "?";
			$("files").replaceChildren();
			for (const file of plan.changes) {
				const row = make("div"), action = make("span", file.create ? "Создать" : "Изменить");
				if (file.create) action.className = "created";
				row.append(action, make("code", file.name));
				$("files").append(row);
			}
			$("warnings").replaceChildren(...plan.warnings.map(text => make("p", text)));
			$("plan").showModal();
			$("cancel").focus();
		} catch (error) {
			status(error.message, "error");
			$("status").scrollIntoView({block: "nearest"});
		} finally { lock(false); }
	};
	$("cancel").onclick = () => $("plan").close();
	$("save").onclick = async () => {
		$("plan").close();
		lock(true);
		try {
			const saved = await api("/save", request);
			dirty = false;
			if (await load(request.job.code)) {
				status("Сохранено · " + saved.files.length + " файлов · Предыдущие версии в разделе «Копии»", "ok");
			}
		} catch (error) { status(error.message, "error"); }
		finally {
			lock(false);
			$("status").scrollIntoView({block: "nearest"});
		}
	};
	window.addEventListener("beforeunload", e => {
		if (dirty) { e.preventDefault(); e.returnValue = true; }
	});
	window.addEventListener("keydown", e => {
		if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
			e.preventDefault();
			if (dirty && !busy && !document.querySelector("dialog[open]")) $("form").requestSubmit();
		}
	});
	load(new URLSearchParams(location.search).get("job"));
})();
