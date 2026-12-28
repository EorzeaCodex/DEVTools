"use strict";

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

// Общая шапка сохраняет выравнивание столбцов даже при разной длине описаний.
function renderGuidePreview(body, snapshot, pair, local, row, headings, onReview) {
	body.replaceChildren();
	body.hidden = !snapshot;
	if (!snapshot) return;
	const label = body.insertRow().insertCell();
	label.className = "se-label";
	label.colSpan = row.cells.length;
	const remote = pair?.b;
	const date = new Date(snapshot.time).toLocaleString("ru-RU");
	label.textContent = "FFXIV EU · " + date;
	if (!remote) {
		label.append(!pair ? " · Раздел не найден" : pair.kind === "review" ? " · Проверь пару в сверке" : " · Умение не найдено");
		return;
	}
	label.append("  ·  № " + pair.to + (pair.kind === "review" ? " · Проверь пару" : ""));
	if (pair.review && onReview) label.append(guideReviewButton(pair, onReview));
	const changes = pair.fields;
	const fields = {
		skill: ["name"], jobclass: ["level", "owners"], distant_range: ["range", "radius", "radius_img"],
	};
	const other = body.insertRow();
	for (const [name, title] of Object.entries(headings)) {
		const keys = fields[name] || [name];
		let cell = row.querySelector("." + name);
		if (!cell) {
			if (!keys.some(k => remote[k] && remote[k] !== "-")) continue;
			cell = row.insertCell(other.cells.length);
			cell.className = name;
			cell.textContent = "—";
		}
		const target = other.insertCell();
		target.className = name;
		if (name !== "skill" && name !== "content") target.dataset.label = name === "cost" ? title + " MP" : title;
		if (name === "content" && changes.includes("numbers")) {
			highlightGuideNumbers(cell, target, local.content, remote.content);
			continue;
		}
		if (keys.some(k => changes.includes(k))) {
			cell.classList.add("se-different");
			target.classList.add("se-different");
		}
		// Внешние тексты выводим без HTML, включая переносы в английском эффекте.
		if (name === "skill") {
			const wrap = document.createElement("div");
			wrap.className = "skill_wrapper";
			const icon = new Image(42, 42);
			icon.alt = "";
			icon.src = getIconUrl(remote.skill_icon);
			const strong = document.createElement("strong");
			strong.textContent = remote.name;
			wrap.append(icon, strong);
			target.append(wrap);
		} else if (name === "jobclass") {
			target.textContent = [remote.owners, remote.level && "Lv. " + remote.level].filter(Boolean).join("\n") || "—";
		} else if (name === "distant_range") {
			const range = document.createElement("div"), radius = document.createElement("div");
			range.className = "range";
			radius.className = "radius";
			const arrow = new Image();
			arrow.alt = "";
			arrow.src = "/Assets/images/main/Range.png";
			range.append(arrow, remote.range || "—");
			radius.append(guideShape(remote, {iconOnly: true}), remote.radius || "—");
			target.append(range, radius);
		} else target.textContent = remote[name] || "—";
	}
	label.colSpan = other.cells.length;
}
