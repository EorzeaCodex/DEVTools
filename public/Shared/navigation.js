(() => {
	const icons = {
		home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
		jobs: "M12 2 3 6v6q0 6 9 10 9-4 9-10V6z M12 7v9 M8 11h8",
		abilities: "M13 4H4v16h16v-9 M9 15l4-1 9-9-3-3-9 9z M17 4l3 3",
		combo: "M3 5h6v6H3z M15 13h6v6h-6z M9 8h6q3 0 3 3v2 M6 11v5h5m-2-2 2 2-2 2",
		search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6M7 10h6M10 7v6",
		skills: "M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5",
		gs: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h4",
		backups: "M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v6l4 2",
		site: "M3 11l9-8 9 8 M5 10v11h5v-6h4v6h5V10",
		battle: "M4 3l4 1 11 12-3 3L4 7z M14 21l7-7 M18 18l3 3 M14 7l3-3 4-1-1 4-3 3 M9 14l-4 4m-2-4 7 7m-4-3-3 3",
		craft: "M4 7l5-5 8 8-5 5z M15 4l5 5 M10 12l-8 8 2 2 8-8",
		add: "M12 5v14M5 12h14",
		download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
		upload: "M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4",
		save: "M4 3h12l5 5v13H3V3z M8 3v6h8V3M8 21v-7h8v7",
		refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
		copy: "M9 9h12v12H9zM15 6V3H3v12h3",
		compare: "M4 7h16l-4-4M20 17H4l4 4",
		undo: "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2",
		redo: "m15 5 6 6-6 6M21 11H10a6 6 0 0 0-6 6v2",
		open: "M6 18 18 6 M7 6h11v11",
	};
	const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`;
	const tools = [
		["home", "Обзор", "/"],
		["jobs", "Профессии", "/JobManager", "Редактор профессий", "Создание и настройка профессий"],
		["abilities", "Умения", "/SkillEditor", "Редактор умений", "Параметры, иконки и эффекты"],
		["combo", "Комбо", "/ComboEditor", "Конструктор комбо", "Цепочки умений и экспорт JSON"],
		["skills", "Иконки умений", "/SkillViewer", "Иконки умений", "Поиск и копирование ссылок"],
		["search", "Глобальный поиск", "/GlobalSearch", "Глобальный поиск", "Сверка и обновление каталога умений"],
		["gs", "Gold Saucer", "/GSEditor", "Gold Saucer", "Статьи, иллюстрации и таблицы"],
		["backups", "Копии", "/Backups", "Резервные копии", "Сравнение версий и откат файлов"],
	];
	const site = [
		["site", "Главная", "/index"],
		["battle", "Боевые профессии", "/JobGuide"],
		["craft", "Ремесло и сбор", "/CraftingGatheringGuide"],
		["gs", "Gold Saucer", "/GoldSaucer"],
	];
	const active = document.body.dataset.tool;
	const nav = document.createElement("aside");
	nav.className = "rail";
	nav.innerHTML = `
		<a class="brand" href="/">
			<svg viewBox="0 0 40 44" aria-hidden="true">
				<path fill="#d2cfff" d="M20 1 3 13l17 30 17-30z"/>
				<path fill="#9184ff" d="M20 1v42L3 13z"/>
				<path fill="#b9b1ff" d="M3 13h34L20 1z"/>
				<path fill="#6554cf" d="m3 13 17 30-7-26 7-16z"/>
				<path fill="#eeeaff" d="m20 1 7 16 10-4z"/>
				<path fill="#8472ee" d="M27 17 20 43l17-30z"/>
			</svg>
			<span>DEVTools<small>FFXIV Job Guide RU</small></span>
		</a>
		<nav aria-label="Инструменты">
			${tools.map(([key, label, href]) => `<a href="${href}" data-section="${key}" ${key === active ? 'aria-current="page"' : ""}>${icon(key)}${label}</a>`).join("")}
		</nav>
		<details class="site-links" ${matchMedia("(min-width: 961px)").matches ? "open" : ""}>
			<summary>Страницы сайта</summary>
			${site.map(([key, label, href]) => `<a target="_blank" rel="noopener" href="${href}">${icon(key)}${label}${icon("open")}</a>`).join("")}
		</details>`;
	document.body.prepend(nav);
	const current = nav.querySelector("[aria-current]");
	if (current && nav.querySelector("nav").scrollWidth > nav.clientWidth) {
		current.scrollIntoView({block: "nearest", inline: "center"});
	}

	const title = document.querySelector(".page-title");
	if (title && icons[active]) title.insertAdjacentHTML("afterbegin", icon(active));
	for (const button of document.querySelectorAll(".page-head [data-icon], .page-tools [data-icon]")) {
		button.insertAdjacentHTML("afterbegin", icon(button.dataset.icon));
	}

	const cards = document.getElementById("tools");
	if (cards) {
		cards.innerHTML = tools.slice(1).map(([key, , href, title, description]) => `
			<a href="${href}" class="tool-link ${key}">
				${icon("open")}
				<strong>${title}</strong>
				<span>${description}</span>
			</a>`).join("");
	}
})();
