"use strict";

function guideDate(snapshot) {
	const time = new Date(snapshot.time);
	return Number.isFinite(time.getTime()) ? time.toLocaleString("ru-RU") : "Дата неизвестна";
}

function guideIcon(path) {
	return /^https:\/\/lds-img\.finalfantasyxiv\.com\/[\w./-]+\.png(?:\?[^#]*)?$/i.test(path) ? path : getIconUrl(path);
}

function guideShape(item, {iconOnly = false} = {}) {
	const code = GuideDiff.shapeCode(item);
	const box = document.createElement("span");
	box.className = "guide-shape";
	if (!code && !item?.shape) {
		if (iconOnly) return "";
		box.textContent = "—";
		return box;
	}
	const icon = new Image(24, 24);
	icon.alt = "";
	if (code) icon.src = "/Assets/images/DoWDoM/Radius/" + code + ".png";
	else if (/^https:\/\/lds-img\.finalfantasyxiv\.com\/[\w./-]+\.png(?:\?[^#]*)?$/i.test(item.shape)) icon.src = item.shape;
	if (iconOnly) {
		icon.alt = code || "Форма области";
		return icon.src ? icon : "";
	}
	if (icon.src) box.append(icon);
	box.append(code || "Проверить форму");
	return box;
}

function highlightGuideNumbers(left, right, a, b) {
	const changes = GuideDiff.changedNumbers(a, b);
	for (const [side, node] of [left, right].entries()) {
		const text = String((side ? b : a) || "—").replace(/<br\s*\/?>/gi, "\n");
		node.replaceChildren();
		let offset = 0, index = 0;
		for (const match of text.matchAll(GuideDiff.numberPattern)) {
			if (!changes[side].has(index++)) continue;
			const mark = document.createElement("mark");
			mark.textContent = match[0];
			node.append(text.slice(offset, match.index), mark);
			offset = match.index + match[0].length;
		}
		node.append(text.slice(offset));
	}
}

function guideReviewButton(pair, onReview) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "guide-review-button";
	button.textContent = pair.reviewed ? "✓ Эффект проверен · Отменить" : "Отметить эффект как проверенный";
	button.title = pair.reviewed ? "Снова показывать различия в числах" : "Скрыть различия в числах до изменения одного из описаний";
	button.setAttribute("aria-pressed", String(pair.reviewed));
	button.onclick = () => onReview(pair);
	return button;
}

// Сохраняем разметку ядра и ссылки комбо, подсвечиваем только отличающиеся числа.
function markCardNumbers(article, changes) {
	let index = 0;
	for (const paragraph of article.querySelectorAll(".description p")) {
		const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
		const nodes = [];
		while (walker.nextNode()) nodes.push(walker.currentNode);
		let offset = 0;
		const ranges = [];
		for (const match of paragraph.textContent.matchAll(GuideDiff.numberPattern)) {
			if (changes.has(index++)) ranges.push([match.index, match.index + match[0].length]);
		}
		ranges.reverse();
		for (const node of nodes) {
			const end = offset + node.length;
			for (const [a, b] of ranges) {
				if (a >= end || b <= offset) continue;
				const range = document.createRange();
				range.setStart(node, Math.max(a - offset, 0));
				range.setEnd(node, Math.min(b, end) - offset);
				range.surroundContents(document.createElement("mark"));
			}
			offset = end;
		}
	}
}

// Параметры без значения ядро пропускает, поэтому ищем их по подписи.
function markCardFields(article, fields) {
	const labels = {Применение: "cast", Перезарядка: "recast", Стоимость: "cost", Дальность: "range", Радиус: "radius"};
	const targets = {name: ".identity h3", level: ".meta .level", classification: ".meta .type"};
	for (const field of fields) {
		if (targets[field]) article.querySelector(targets[field])?.classList.add("se-different");
	}
	for (const term of article.querySelectorAll(".summary dt")) {
		const key = labels[term.textContent];
		if (fields.includes(key) || (key === "radius" && fields.includes("radius_img"))) {
			term.nextElementSibling.classList.add("se-different");
		}
	}
}

// Внешние данные передаём карточке как текст. Иконки FFXIV Lodestone проверяем отдельно.
function guideCard(remote, position, local) {
	const {name, classification, cast, recast, range, radius, cost, level, owners, content} = remote;
	const icons = GuideDiff.ownerIcons(owners, JOBS);
	if (!icons.job_icon && !icons.job_class_01) {
		for (const key of ["job_icon", "job_class_01", "job_class_02", "job_class_03"]) {
			if (local[key]) icons[key] = local[key];
		}
	}
	const skill = {
		name, classification, cast, recast, range, radius, cost, level, ...icons,
		ordinal: String(position).padStart(2, "0"), key: "FFXIV Lodestone",
		radius_img: GuideDiff.shapeCode(remote), content: (content || "").replace(/\r?\n/g, "<br>"),
	};
	const article = SiteCore.card(skill, {attribute: "data-source", items: []});
	article.removeAttribute("id");
	const url = guideIcon(remote.skill_icon);
	if (url) {
		const badge = article.querySelector(".identity .badge");
		const icon = new Image();
		icon.alt = "";
		const initials = badge.textContent;
		icon.onerror = () => { badge.textContent = initials; };
		badge.replaceChildren(icon);
		icon.src = url;
	}
	if (classification) article.querySelector(".meta .type").textContent = classification;
	if (owners && icons.job_icon) article.querySelector(".meta img").title = owners;
	if (level) article.querySelector(".meta .level").textContent = "Lv. " + level;
	if (!skill.radius_img && remote.shape) {
		const term = [...article.querySelectorAll("dt")].find(dt => dt.textContent === "Радиус");
		term?.nextElementSibling.prepend(guideShape(remote, {iconOnly: true}));
	}
	return article;
}

function renderGuidePreview(container, snapshot, pair, local, article, onReview) {
	container.replaceChildren();
	container.hidden = !snapshot;
	if (!snapshot) return;
	const bar = document.createElement("div");
	bar.className = "se-heading";
	const title = document.createElement("strong");
	title.textContent = "FFXIV Lodestone";
	const date = document.createElement("span");
	date.textContent = guideDate(snapshot);
	bar.append(title, date);
	container.append(bar);
	const sourceName = pair?.a?.sourceName;
	const alias = sourceName && sourceName !== local.name && local.name === pair.b?.name;
	if (!pair?.b || pair.kind === "review" || alias) {
		const message = document.createElement("span");
		if (alias) message.textContent = "В базе «" + sourceName + "»";
		else if (!pair?.b) message.textContent = pair ? "Умение не найдено" : "Раздел не найден";
		else message.textContent = "Проверь пару в сверке";
		bar.append(message);
		if (!pair?.b) return;
	}
	if (pair.review && onReview) bar.append(guideReviewButton(pair, onReview));
	const other = guideCard(pair.b, pair.to, local);
	const cards = document.createElement("div");
	cards.className = "skills";
	cards.dataset.view = "list";
	cards.append(other);
	container.append(cards);
	for (const card of [article, other]) markCardFields(card, pair.fields);
	if (pair.fields.includes("numbers")) {
		const [left, right] = GuideDiff.changedNumbers(local.content, pair.b.content);
		markCardNumbers(article, left);
		markCardNumbers(other, right);
	}
}
