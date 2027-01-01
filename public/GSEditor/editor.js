const canvas = document.getElementById("editor-canvas");
let activeBlock = null;
let copiedHTML = "";

document.getElementById("show-export").onclick = showExport;
document.getElementById("close-export").onclick = closeExport;
canvas.ondrop = event => event.preventDefault();
canvas.addEventListener("click", event => {
	if (event.target.closest("a")) event.preventDefault();
}, true);

const menuItems = menuGroups.flatMap((g) => g.items);

const sidebar = document.getElementById("sidebar-btns");
menuGroups.forEach((group) => {
	const h = document.createElement("div");
	h.className = "sidebar-group-title";
	h.textContent = group.label;
	sidebar.appendChild(h);
	group.items.forEach((i) => {
		const b = document.createElement("button");
		b.className = "comp-btn";
		b.innerText = i.n;
		b.onclick = () => addBlock(i.id);
		sidebar.appendChild(b);
	});
});

function addBlock(type, target = canvas) {
	const wrapper = document.createElement("div");
	wrapper.className = "block-wrapper";
	wrapper.dataset.type = type;

	const toolbar = document.createElement("div");
	toolbar.className = "floating-toolbar";
	toolbar.onclick = event => event.stopPropagation();
	function button(label, action, css = "", parent = toolbar) {
		const item = document.createElement("button");
		item.type = "button";
		item.className = "ft-btn " + css;
		item.textContent = label;
		item.onclick = action;
		parent.append(item);
		return item;
	}
	button("↑", e => move(e, toolbar, -1));
	button("↓", e => move(e, toolbar, 1));
	const label = document.createElement("label");
	label.className = "ft-btn ft-check";
	const check = document.createElement("input");
	check.type = "checkbox";
	check.onchange = () => toggleMahjong(check);
	label.append(check, " mahjong");
	toolbar.append(label);
	for (const [title, format] of [["Красный", formatRed], ["Ссылка", formatLink], ["↵ Перенос", insertBrAtCursor]]) {
		const item = button(title, () => {
			const selection = window.getSelection();
			if (!selection.rangeCount) return;
			const node = selection.getRangeAt(0).commonAncestorContainer;
			const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
			if (element.isContentEditable && element.closest(".block-wrapper") === wrapper) format();
		}, "primary");
		item.onmousedown = e => e.preventDefault();
	}
	if (type === "group" || type === "ground_mahjong") {
		const toggle = button("+ Добавить", e => toggleNest(e, toggle), "primary");
		const menu = document.createElement("div");
		menu.className = "nested-menu";
		for (const item of menuItems) button(item.n, e => addNested(e, item.id), "", menu);
		toolbar.append(menu);
	}
	if (type === "table" || type === "icon_table") button("+ Строка", addTr, "primary");
	if (type === "guide_list" || type === "rule_list") button("+ Пункт", addLi, "primary");
	button("✕", e => del(e, toolbar), "del").setAttribute("aria-label", "Удалить блок");

	const content = document.createElement("div");
	content.className = "block-content";
	content.innerHTML = templates[type];
	wrapper.append(toolbar, content);
	if (type === "img") {
		const box = document.createElement("div");
		box.className = "img-edit-box";
		const input = document.createElement("input");
		input.placeholder = "URL картинки…";
		input.value = content.querySelector("img").getAttribute("src");
		input.oninput = () => updImg(input);
		box.append(input);
		wrapper.append(box);
	}

	wrapper.onclick = (e) => {
		e.stopPropagation();
		setActive(wrapper);
	};
	makeEdit(wrapper);
	target.appendChild(wrapper);
	setActive(wrapper);
}

function toggleMahjong(checkbox) {
	const targetElement = checkbox.closest(".block-wrapper").querySelector(".block-content").firstElementChild;

	if (checkbox.checked) {
		targetElement.classList.add("mahjong");
		if (targetElement.tagName === "H2" && targetElement.classList.contains("gs_title")) {
			const img = targetElement.querySelector("img");
			if (img) img.remove();
		}
	} else {
		targetElement.classList.remove("mahjong");
		if (targetElement.tagName === "H2" && targetElement.classList.contains("gs_title")) {
			if (!targetElement.querySelector("img")) {
				const img = document.createElement("img");
				img.src = "/Assets/images/GoldSaucer/star.png";
				targetElement.prepend(img);
			}
		}
	}
}

function setActive(el) {
	if (activeBlock) activeBlock.classList.remove("active");
	activeBlock = el;
	activeBlock.classList.add("active");
	document.querySelectorAll(".nested-menu").forEach((m) => (m.style.display = "none"));
}

function makeEdit(cont) {
	const selector = "h2, h3, h4, h5, p, td, th, li, a";
	const fields = [...cont.querySelectorAll(selector)];
	if (cont.matches(selector)) fields.push(cont);
	fields.forEach((el) => {
		el.contentEditable = true;
		el.onkeydown = (e) => {
			if (e.key === "Enter") {
				e.preventDefault();
				e.stopPropagation();
				insertBrAtCursor();
			}
		};

		el.onpaste = (e) => {
			e.preventDefault();
			let text = e.clipboardData.getData("text/plain");
			text = text.replace(/\r?\n/g, " ").replace(/\s\s+/g, " ");
			e.stopPropagation();
			document.execCommand("insertText", false, text);
		};
	});

	cont.querySelectorAll("img").forEach((img) => {
		img.onclick = () => {
			const url = prompt("URL картинки:", img.getAttribute("src") || "");
			if (!url) return;
			if (!GSArticle.validUrl("src", url)) return alert("Укажите URL картинки по HTTPS или путь /Assets/images/…");
			img.src = url;
			const input = img.closest(".block-wrapper").querySelector(":scope > .img-edit-box input");
			if (input) {
				input.value = url;
				input.setCustomValidity("");
			}
		};
	});
}

function insertBrAtCursor() {
	const s = window.getSelection();
	if (!s.rangeCount) return;
	const r = s.getRangeAt(0);
	const br = document.createElement("br");
	r.deleteContents();
	r.insertNode(br);
	r.setStartAfter(br);
	r.collapse(true);
	s.removeAllRanges();
	s.addRange(r);
}

function formatRed() {
	const s = window.getSelection();
	if (s.isCollapsed) return;
	const r = s.getRangeAt(0);
	const span = document.createElement("span");
	span.className = "gs_text_red";
	span.appendChild(r.extractContents());
	r.insertNode(span);
	s.removeAllRanges();
}

function formatLink() {
	const s = window.getSelection();
	if (s.isCollapsed) return;
	const url = prompt("URL ссылки:", "https://");
	if (!url) return;
	if (!GSArticle.validUrl("href", url)) return alert("Укажите HTTPS-ссылку или якорь.");
	const r = s.getRangeAt(0);
	const a = document.createElement("a");
	a.className = "gs_link";
	a.href = url;
	a.appendChild(r.extractContents());
	r.insertNode(a);
	s.removeAllRanges();
}

function addTr(e) {
	e.stopPropagation();
	const table = activeBlock.querySelector("table");
	const tbody = table.querySelector("tbody") || table;
	const rows = tbody.querySelectorAll(":scope > tr");
	const row = rows[rows.length - 1].cloneNode(true);
	row.querySelectorAll("td, th").forEach((cell) => {
		if (!cell.querySelector("img")) cell.textContent = "...";
	});
	tbody.appendChild(row);
	makeEdit(row);
}

function addLi(e) {
	e.stopPropagation();
	const list = activeBlock.querySelector("ul");
	const items = list.querySelectorAll(":scope > li");
	const li = items[items.length - 1].cloneNode(true);
	const textEls = li.querySelectorAll("h2, h3, h4, h5, p");
	if (textEls.length) {
		textEls.forEach((el) => (el.textContent = ""));
	} else {
		li.textContent = "";
	}
	list.appendChild(li);
	makeEdit(li);
}

function toggleNest(e, b) {
	e.stopPropagation();
	const m = b.nextElementSibling;
	m.style.display = m.style.display === "flex" ? "none" : "flex";
}

function addNested(e, t) {
	e.stopPropagation();
	const container = activeBlock.querySelector(".gs_group, .gs_ground_mahjong");
	if (container) addBlock(t, container);
}

function move(e, b, d) {
	e.stopPropagation();
	const w = b.closest(".block-wrapper");
	if (d === -1 && w.previousElementSibling) w.parentNode.insertBefore(w, w.previousElementSibling);
	if (d === 1 && w.nextElementSibling) w.parentNode.insertBefore(w.nextElementSibling, w);
}

function del(e, b) {
	e.stopPropagation();
	b.closest(".block-wrapper").remove();
	activeBlock = null;
}

function updImg(i) {
	const img = i.closest(".block-wrapper").querySelector("img");
	const valid = GSArticle.validUrl("src", i.value);
	i.setCustomValidity(valid ? "" : "Укажите URL картинки по HTTPS или путь /Assets/images/…");
	if (valid) img.src = i.value;
}

function getCleanHTML(container) {
	let html = "";
	const children = container.children;

	for (let i = 0; i < children.length; i++) {
		const w = children[i];
		if (!w.classList.contains("block-wrapper")) continue;

		const type = w.dataset.type;
		const contentBox = w.querySelector(":scope > .block-content");

		if (!contentBox) continue;

		if (type === "group" || type === "ground_mahjong") {
			const groupContainer = contentBox.querySelector(".gs_group, .gs_ground_mahjong");

			if (groupContainer) {
				const innerHTML = getCleanHTML(groupContainer);
				const baseClass = type === "group" ? "gs_group" : "gs_ground_mahjong";
				const extraClasses = Array.from(groupContainer.classList)
					.filter((c) => c !== "gs_group" && c !== "gs_ground_mahjong")
					.join(" ");

				html += `<div class="${baseClass} ${extraClasses}">\n${innerHTML}</div>\n`;
			}
		} else {
			const temp = contentBox.cloneNode(true);
			temp.querySelectorAll("[contenteditable]").forEach((el) => el.removeAttribute("contenteditable"));
			html += temp.innerHTML + "\n";
		}
	}
	return html;
}

function showExport() {
	const invalid = canvas.querySelector(".img-edit-box input:invalid");
	if (invalid) {
		setActive(invalid.closest(".block-wrapper"));
		invalid.reportValidity();
		return;
	}
	const finalHTML = getCleanHTML(canvas);
	try { GSArticle.parse(finalHTML); }
	catch (error) { alert(error.message); return; }
	document.getElementById("export-code").value = finalHTML.trim();
	document.getElementById("copy-html").textContent = "Копировать HTML";
	document.getElementById("code-modal").showModal();
}

function closeExport() {
	document.getElementById("code-modal").close();
}

document.getElementById("copy-html").onclick = async function () {
	const code = document.getElementById("export-code");
	try {
		const html = code.value;
		await navigator.clipboard.writeText(html);
		copiedHTML = html;
		this.textContent = "Скопировано";
	} catch {
		code.select();
		this.textContent = "Нажмите Ctrl+C";
	}
};

document.onclick = (e) => {
	if (!e.target.closest(".block-wrapper") && !e.target.closest(".sidebar-left")) {
		if (activeBlock) activeBlock.classList.remove("active");
		activeBlock = null;
		document.querySelectorAll(".nested-menu").forEach((m) => (m.style.display = "none"));
	}
};

function protectDrafts(event) {
	if (!canvas.childElementCount || getCleanHTML(canvas).trim() === copiedHTML) return;
	event.preventDefault();
	event.returnValue = true;
}

window.addEventListener("beforeunload", protectDrafts);
