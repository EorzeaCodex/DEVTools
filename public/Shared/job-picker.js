"use strict";

// На странице одно окно. При каждом открытии берём актуальный набор доступных записей.
const createJobPicker = (() => {
	const $ = id => document.getElementById(id);
	const dialog = document.createElement("dialog");
	dialog.id = "job-dialog";
	dialog.setAttribute("closedby", "any");
	if (!("closedBy" in dialog)) {
		// В старых браузерах и фон, и отступы внутри окна получают один target.
		const outside = event => {
			if (event.target !== dialog) return false;
			const {left, top, right, bottom} = dialog.getBoundingClientRect();
			return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
		};
		let startedOutside = false;
		dialog.addEventListener("pointerdown", event => { startedOutside = outside(event); });
		dialog.addEventListener("click", event => {
			if (startedOutside && outside(event)) dialog.close();
			startedOutside = false;
		});
	}
	dialog.setAttribute("aria-labelledby", "job-heading");
	dialog.innerHTML = `
		<div class="bar">
			<h2 id="job-heading" tabindex="-1" autofocus><span id="job-heading-text"></span> <span class="count" id="job-total"></span></h2>
			<input id="job-search" class="find" type="search" autocomplete="off" placeholder="Название, код или роль" aria-label="Поиск профессии">
			<button type="button" id="job-close" aria-label="Закрыть">×</button>
		</div>
		<div id="job-options">
			<div id="job-groups"></div>
			<p class="hint" id="job-empty" hidden>Ничего не найдено. Измени запрос.</p>
		</div>
		<div class="bar job-footer">
			<button type="button" id="job-roles">
				<svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true">
					<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a6.5 5 0 0 1 13 0v1M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3.5 5v1"/>
				</svg>
				<span id="job-special"></span>
			</button>
			<span class="hint" id="job-caption"></span>
		</div>
`;
	document.body.append(dialog);
	const query = $("job-search"), common = $("job-roles"), caption = $("job-caption");
	$("job-close").onclick = () => dialog.close();

	return function createPicker(trigger, onSelect, options = {}) {
		const {entries = jobOptions, special, title = "Профессии", compact = false} = options;
		let selected = "";
		const placeholder = trigger.textContent;
		trigger.type = "button";
		trigger.classList.add("job-trigger");
		trigger.setAttribute("aria-haspopup", "dialog");
		trigger.setAttribute("aria-controls", "job-dialog");
		trigger.innerHTML = `
			<span class="job-current"></span>
			<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
					<rect x="1.5" y="1.5" width="6" height="6" rx="1.5"/><rect x="10.5" y="1.5" width="6" height="6" rx="1.5"/>
					<rect x="1.5" y="10.5" width="6" height="6" rx="1.5"/><rect x="10.5" y="10.5" width="6" height="6" rx="1.5"/>
				</svg>`;
		const content = trigger.querySelector(".job-current");
		content.textContent = placeholder;

		function choose(value) {
			dialog.close();
			return onSelect(value);
		}

		trigger.onclick = () => {
			query.value = "";
			$("job-heading-text").textContent = title;
			common.hidden = !special;
			$("job-special").textContent = special?.label || "";
			common.onclick = special ? () => choose(special.value) : null;
			common.setAttribute("aria-pressed", String(special?.value === selected));
			const items = createJobDirectory({
				list: $("job-groups"), query, total: $("job-total"), empty: $("job-empty"),
				entries: entries(), onSelect: choose,
			});
			const current = items.get(selected)?.name || special?.label || "";
			caption.textContent = current;
			for (const [value, {tile, name}] of items) {
				tile.setAttribute("aria-pressed", String(value === selected));
				tile.onfocus = tile.onmouseenter = () => { caption.textContent = name; };
				tile.onblur = tile.onmouseleave = () => { caption.textContent = current; };
			}
			query.onkeydown = event => {
				if (event.key !== "Enter" || event.isComposing || !query.value.trim()) return;
				const matches = [...items.values()].filter(({tile}) => !tile.hidden);
				if (matches.length === 1) matches[0].tile.click();
				else matches[0]?.tile.focus();
			};
			dialog.showModal();
			$("job-options").scrollTop = 0;
			if (window.matchMedia("(pointer: fine)").matches) query.focus();
		};

		// Только вызывающий редактор знает, прошла ли загрузка и подтверждена ли смена.
		return function setJob(value) {
			selected = trigger.value = value;
			const entry = entries().find(job => (job.value ?? job.code) === value);
			const label = entry ? jobName(entry) : (special?.value === value ? special.label : value || placeholder);
			content.replaceChildren();
			if (entry?.code) content.append(jobImage(entry.code));
			else if (special?.value === value) content.append(common.querySelector("svg").cloneNode(true));
			if (!compact) {
				content.append(label);
				if (entry?.code) {
					const badge = document.createElement("small");
					badge.textContent = entry.code;
					content.append(badge);
				}
			}
			trigger.title = title + " · " + label;
			trigger.setAttribute("aria-label", trigger.title);
		};
	};
})();
