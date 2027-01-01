"use strict";

(() => {
	const live = document.currentScript.dataset.live === "true";
	const job = typeof JOB === "object" ? JOB : null;
	const host = document.createElement("aside");
	host.id = "devtools-dock";
	// Стили внутри Shadow DOM загружаются без блокировки первого кадра.
	host.style.display = "none";
	const root = host.attachShadow({mode: "open"});
	root.innerHTML = `
		<link id="dock-style" rel="stylesheet" href="/DEVTools/Shared/debug.css">
		<div class="dock">
			<section id="panel" hidden aria-label="Настройки предпросмотра">
				<header><strong>Предпросмотр</strong><a href="/" target="_blank" rel="noopener">DEV Tools ↗</a></header>
				<label id="live-row">Автообновление<input type="checkbox" id="reload" role="switch"></label>
				<div id="skills">
					<label>Показывать ключи умений<input type="checkbox" id="keys" role="switch"></label>
					<fieldset><legend>При нажатии на умение</legend>
						<div class="modes">
							<button data-mode="normal">Обычно</button>
							<button data-mode="json">JSON</button>
							<button data-mode="edit">Редактор</button>
						</div>
					</fieldset>
					<details id="inspector" hidden><summary></summary><pre></pre></details>
				</div>
				<p id="note" role="status" hidden></p>
			</section>
			<button id="toggle" aria-expanded="false" aria-controls="panel" aria-label="Настройки DEVTools">
				<svg width="17" height="20" viewBox="0 0 18 22" fill="currentColor" aria-hidden="true">
					<path d="M9 0 1 6 9 22 17 6Z" opacity=".45"/><path d="M9 0 5 6 9 22 13 6Z"/><path d="M9 0v22l4-16Z" fill="#7460c6"/>
				</svg>
				<b>DEV Tools</b><span id="badge"></span>
				<svg class="chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="m2 8 4-4 4 4" stroke="currentColor" stroke-width="1.5"/></svg>
			</button>
		</div>`;
	const $ = id => root.getElementById(id);
	$("dock-style").onload = () => { host.style.display = ""; };
	const modes = root.querySelectorAll("[data-mode]");
	const titles = new WeakMap();
	const storageKey = "devtools.preview";
	let mode = "normal", inspection = 0, settings = {};
	$("live-row").hidden = !live;
	$("skills").hidden = !job;

	function expand(open) {
		if ($("panel").hidden === !open) return;
		$("panel").hidden = !open;
		$("toggle").setAttribute("aria-expanded", String(open));
		host.toggleAttribute("data-open", open);
	}

	const selector = "[data-skill-cards] article";
	function skillAttribute(row) {
		return Array.from(row.attributes).find(a => a.name.startsWith("db-"));
	}

	function showKeys(enabled, rows = document.querySelectorAll(selector)) {
		for (const row of rows) {
			if (!enabled) {
				if (titles.has(row) && row.title === titles.get(row)) row.removeAttribute("title");
				titles.delete(row);
				continue;
			}
			if (row.title) continue;
			const attr = skillAttribute(row);
			if (attr) {
				row.title = attr.value;
				titles.set(row, attr.value);
			}
		}
	}

	function apply(next) {
		settings = next;
		const paused = live && settings.reload === false;
		$("reload").checked = live && !paused;
		if (host.hasAttribute("data-paused") !== paused) {
			host.toggleAttribute("data-paused", paused);
			window.dispatchEvent(new Event("devtools:preview-reload"));
		}
		$("keys").checked = settings.keys === true;
		if (job) showKeys($("keys").checked);
		mode = ["json", "edit"].includes(settings.mode) ? settings.mode : "normal";
		for (const button of modes) button.setAttribute("aria-pressed", String(mode === button.dataset.mode));
		$("inspector").hidden = mode !== "json" || !$("inspector").querySelector("summary").textContent;
		if (mode !== "json") inspection++;
		const label = mode === "edit" ? "Редактор" : mode === "json" ? "JSON" : job?.code;
		$("badge").textContent = [job && label, paused && "Пауза"].filter(Boolean).join(" · ");
	}

	function read() {
		try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
		catch { return {}; }
	}

	function change(update) {
		apply({...settings, ...update});
		try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
		catch {
			$("note").hidden = false;
			$("note").textContent = "Настройки действуют до перезагрузки страницы.";
		}
	}

	async function inspect(key, file) {
		const id = ++inspection;
		const inspector = $("inspector");
		const pre = inspector.querySelector("pre");
		inspector.querySelector("summary").textContent = key;
		pre.textContent = "Загрузка…";
		inspector.hidden = false;
		inspector.open = true;
		expand(true);
		try {
			const res = await fetch(file, {cache: "no-store"});
			if (!res.ok) throw Error("HTTP " + res.status);
			const db = await res.json();
			if (id !== inspection) return;
			pre.textContent = JSON.stringify(db[key], null, 2) ?? "Умение не найдено";
		} catch (error) {
			if (id === inspection) pre.textContent = error.message;
		}
	}

	$("toggle").onclick = () => expand($("panel").hidden);
	$("keys").onchange = () => change({keys: $("keys").checked});
	$("reload").onchange = () => change({reload: $("reload").checked});
	for (const button of modes) button.onclick = () => change({mode: button.dataset.mode});
	window.addEventListener("storage", event => {
		if (event.key === storageKey || event.key === null) apply(read());
	});
	document.addEventListener("keydown", event => {
		if (event.key === "Escape" && !$("panel").hidden) {
			expand(false);
			$("toggle").focus();
		}
	});
	document.addEventListener("click", event => {
		if (event.target === host) return;
		expand(false);
		if (!job || mode === "normal" || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		if (event.target.closest("a, button, input, select, textarea")) return;
		const row = event.target.closest(selector);
		if (!row) return;
		const attr = skillAttribute(row);
		if (!attr) return;
		if (mode === "edit") {
			const query = new URLSearchParams({job: job.code, skill: attr.value});
			window.open("/SkillEditor?" + query, "_blank", "noopener");
		} else {
			const shared = ["db-role-action", "db-role-traits", "db-pvp-actions"].includes(attr.name);
			inspect(attr.value, shared ? job.files.roleActions : job.files.skills);
		}
	});

	const cards = job && document.querySelector("[data-skill-cards]");
	if (cards) {
		// Ядро создаёт карточки при первом открытии режима.
		new MutationObserver(records => {
			for (const record of records) {
				for (const node of record.addedNodes) {
					if (node.nodeType !== 1) continue;
					if (node.matches("article")) showKeys(settings.keys, [node]);
					else showKeys(settings.keys, node.querySelectorAll("article"));
				}
			}
		}).observe(cards, {childList: true, subtree: true});
	}
	document.body.append(host);
	apply(read());
})();
