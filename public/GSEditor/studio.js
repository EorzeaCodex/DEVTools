"use strict";

(() => {
	const $ = id => document.getElementById(id);
	const make = (tag, text) => {
		const el = document.createElement(tag);
		if (text != null) el.textContent = text;
		return el;
	};
	const names = {
		Cactpot: "Cactpot", ChocoboRacing: "Chocobo Racing", DomanMahjong: "Doman Mahjong",
		Gate: "GATE", FashionReport: "Fashion Report", "Lord-of-Verminion": "Lord of Verminion",
		"Mini-games": "Mini-games", TripleTriad: "Triple Triad",
	};
	const labels = {h2: "Раздел", h3: "Заголовок", h4: "Подзаголовок", h5: "Подсказка", ul: "Список", table: "Таблица",
		th: "Шапка таблицы", td: "Ячейка", li: "Пункт", p: "Абзац", div: "Группа", a: "Текст ссылки", span: "Выделение", strong: "Выделение"};
	const decode = value => {
		const text = make("textarea");
		text.innerHTML = value.replaceAll("<", "&lt;");
		return text.value;
	};
	const encode = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
	const history = [], redo = [];
	let file, source, tag, body, original, blocks = [], index = 0, pending = false, busy = false, typing, timer;
	const dirty = () => body !== original || pending;
	const fragment = block => body.slice(block.from, block.to);
	const selected = () => fragment(blocks[index]);
	const summary = block => decode(fragment(block).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).slice(0, 130) || "Иллюстрация";
	function title(block) {
		const name = block.attrs.class || "";
		if (name.includes("gs_wrapper_images")) return "Изображение";
		if (name.includes("gs_quest_info")) return "Задание";
		if (name.includes("gs_annotation")) return "Совет";
		if (name.includes("gs_text_red")) return "Примечание";
		return labels[block.tag] || block.tag;
	}
	function status(text, kind = "") {
		$("status").textContent = text;
		$("status").dataset.kind = kind;
	}

	function controls() {
		$("page").disabled = busy || !$("page").options.length;
		$("workspace").inert = busy;
		$("import").disabled = $("refresh").disabled = busy;
		$("save").disabled = busy || !tag || !dirty() || pending;
		$("download").disabled = $("preview").disabled = busy || !source || pending;
		$("undo").disabled = !history.length || pending;
		$("redo").disabled = !redo.length || pending;
		$("prev").disabled = pending || !index || blocks[index-1]?.parent !== blocks[index]?.parent;
		$("next").disabled = pending || index >= blocks.length-1 || blocks[index+1]?.parent !== blocks[index]?.parent;
		$("remove").disabled = pending || blocks.length <= 1;
		$("add").disabled = pending;
	}

	function install(name, html, version, ref) {
		const article = GSArticle.split(html);
		GSArticle.replace(html, article.body);
		source = html;
		file = name;
		tag = version;
		body = original = article.body.replaceAll("\r\n", "\n");
		$("file").textContent = "/GoldSaucer/" + file;
		$("mode").hidden = !!tag;
		$("mode").textContent = ref
			? "Открыт снимок " + ref.replace(/^refs\/(heads|remotes)\//, "") + ". Можно править и скачать HTML. Для записи откройте ветку GoldSaucer, обновите список и импортируйте черновик."
			: "Открыт локальный файл. Доступно скачивание HTML. Для записи запустите обновлённый сервер DEVTools в ветке со статьями.";
		$("workspace").hidden = false;
		$("page").value = file;
		$("search").value = "";
		history.length = redo.length = 0;
		index = 0;
		pending = false;
		render();
		$("list").scrollTop = 0;
		status("Открыто · " + blocks.length + " блоков");
	}

	async function open(name, refresh = false) {
		if (dirty() && !confirm("Закрыть статью без сохранения правок?")) {
			$("page").value = file;
			return;
		}
		busy = true;
		controls();
		status("Читаю статьи…");
		try {
			if (refresh) {
				const response = await fetch("/__dev/gold");
				if (!response.ok) throw Error("Перезапустите сервер DEVTools через Start.cmd");
				const {files} = await response.json();
				$("page").replaceChildren(...files.map(f => new Option(names[f.slice(0, -5)] || f, f)));
				if (!files.length) throw Error("Нет статей Gold Saucer. Откройте ветку GoldSaucer или импортируйте HTML.");
				if (!files.includes(name)) name = files[0];
			}
			const response = await fetch("/__dev/gold/" + encodeURIComponent(name));
			if (!response.ok) throw Error(await response.text());
			const data = await response.json();
			install(name, data.source, response.headers.get("ETag"), data.ref);
		} catch (error) {
			$("page").value = file || "";
			status(error.message, "error");
		} finally {
			busy = false;
			controls();
		}
	}

	function draw(frame, html) {
		frame.srcdoc = '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
			'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: http://127.0.0.1:* http://localhost:*; style-src \'unsafe-inline\' http://127.0.0.1:* http://localhost:*; font-src https: http://127.0.0.1:* http://localhost:*">' +
			'<link rel="stylesheet" href="/Assets/css/style.min.css"><link rel="stylesheet" href="/Assets/css/GoldSaucer.min.css">' +
			'<style>html,body{margin:0;min-width:0;background:#eceee7;color:#585858;font:14px/1.5 Arial,sans-serif}' +
			'body .gs_wrapper{width:auto;max-width:760px;min-width:0;padding:16px;margin:auto;overflow-wrap:anywhere}' +
			'.gs_wrapper .gs_wrapper_nav{display:block!important}a{pointer-events:none}img,table{max-width:100%}</style></head>' +
			'<body><div class="gs_wrapper">' + html + '</div></body></html>';
	}

	function preview() {
		clearTimeout(timer);
		const block = blocks[index];
		$("sample").classList.toggle("large", ["div","table","ul"].includes(block.tag));
		draw($("sample"), selected());
	}

	function outline() {
		const query = $("search").value.toLowerCase().trim();
		const buttons = [];
		blocks.forEach((block, i) => {
			const text = summary(block);
			if (query && !(title(block) + " " + fragment(block)).toLowerCase().includes(query)) return;
			const button = make("button");
			button.append(make("small", (i + 1) + " · " + title(block) + (block.parent ? " · " + block.parent : "")), make("span", text));
			if (block.tag === "h2") button.className = "chapter";
			if (i === index) button.setAttribute("aria-current", "true");
			button.onclick = () => {
				if (pending) return status("Сначала примените или сбросьте правку блока", "error");
				index = i;
				render();
			};
			buttons.push(button);
		});
		$("count").textContent = buttons.length;
		$("list").replaceChildren(...(buttons.length ? buttons : [make("p", "Ничего не найдено")]));
	}

	function scan() {
		const {blocks: nodes} = GSArticle.parse(body);
		blocks = nodes.flatMap(node => node.attrs.class?.split(" ").includes("gs_wrapper_nav") && node.children.length
			? node.children.map(child => ({...child, parent: node.attrs.id})) : [node]);
		index = Math.min(index, blocks.length - 1);
	}

	function render() {
		scan();
		outline();
		$("heading").textContent = (index + 1) + " · " + title(blocks[index]);
		$("error").textContent = "";
		typing = null;
		preview();
		fields();
		tab(false);
		controls();
	}

	function change(next, target = index, input = null) {
		try {
			GSArticle.replace(source, next);
			pending = false;
			$("error").textContent = "";
			if (body !== next) {
				if (!input || input !== typing) history.push({body, index});
				if (history.length > 100) history.shift();
				redo.length = 0;
				typing = input;
				body = next;
				index = target;
			}
			if (input) {
				scan();
				clearTimeout(timer);
				timer = setTimeout(() => { preview(); outline(); }, 230);
			} else render();
			status(dirty() ? "Есть несохранённые правки" : "Нет изменений", dirty() ? "dirty" : "");
			controls();
			return true;
		} catch (error) {
			pending = !!input || !$("raw").hidden;
			$("error").textContent = error.message;
			status(error.message, "error");
			controls();
			return false;
		}
	}

	function fields() {
		const markup = selected(), current = blocks[index];
		const start = body.slice(0, current.from), end = body.slice(current.to);
		const parts = GSArticle.parse(markup).fields;
		$("fields").replaceChildren();
		for (const part of parts) {
			const isText = part.type === "text";
			const caption = isText ? labels[part.tag] || "Текст" : {src: "Адрес изображения", href: "Ссылка", alt: "Описание изображения", title: "Подпись"}[part.type];
			const label = make("label", caption);
			const input = make(isText ? "textarea" : "input");
			part.raw = markup.slice(part.from, part.to);
			const initial = decode(part.raw);
			input.value = initial;
			if (isText) input.rows = Math.max(2, Math.min(9, Math.ceil(initial.length / 80)));
			input.onblur = () => { typing = null; };
			input.oninput = () => {
				part.raw = input.value === initial ? markup.slice(part.from, part.to) : encode(input.value).replaceAll("\n", "<br />");
				let cursor = 0, html = "";
				for (const item of parts) {
					html += markup.slice(cursor, item.from) + item.raw;
					cursor = item.to;
				}
				change(start + html + markup.slice(cursor) + end, index, input);
			};
			label.append(input);
			$("fields").append(label);
		}
		if (!parts.length) $("fields").append(make("p", "Добавьте содержимое на вкладке «HTML блока»."));
	}

	function tab(raw) {
		$("fields").hidden = raw;
		$("raw").hidden = !raw;
		$("html").setAttribute("aria-pressed", String(raw));
		$("visual").setAttribute("aria-pressed", String(!raw));
		if (raw) $("code").value = selected();
	}

	function swap(offset) {
		const a = blocks[Math.min(index, index + offset)], b = blocks[Math.max(index, index + offset)];
		change(body.slice(0, a.from) + fragment(b) + body.slice(a.to, b.from) + fragment(a) + body.slice(b.to), index + offset);
	}

	function travel(from, to) {
		to.push({body, index});
		({body, index} = from.pop());
		render();
		status(dirty() ? "Есть несохранённые правки" : "Нет изменений", dirty() ? "dirty" : "");
	}

	for (const group of menuGroups) {
		const row = make("div");
		row.className = "actions";
		$("templates").append(make("h3", group.label), row);
		for (const item of group.items) {
			const button = make("button", item.n);
			button.onclick = () => {
				const block = blocks[index];
				const indent = body.slice(0, block.from).match(/\n[ \t]*$/)?.[0] || "\n\t\t\t\t";
				const snippet = templates[item.id].replace(/(<(?:h[234]|p)\b[^>]*>(?:<img[^>]*>)?)(<\/)/, "$1Новый текст$2");
				$("library").close();
				change(body.slice(0, block.to) + indent + snippet + body.slice(block.to), index + 1);
				if (["group", "ground_mahjong"].includes(item.id)) tab(true);
			};
			row.append(button);
		}
	}

	function review() {
		const a = original.split("\n"), b = body.split("\n");
		let start = 0, end = 0;
		while (start < a.length && a[start] === b[start]) start++;
		while (end < Math.min(a.length, b.length) - start && a.at(-1-end) === b.at(-1-end)) end++;
		$("destination").textContent = "GoldSaucer/" + file + " · со строки " + (start + 1) + " внутри статьи";
		$("diff").replaceChildren(make("pre", "− " + a.slice(start, a.length - end).join("\n").trim()),
			make("pre", "+ " + b.slice(start, b.length - end).join("\n").trim()));
		$("review").showModal();
	}

	async function save() {
		$("review").close();
		if ($("save").disabled) return;
		busy = true;
		controls();
		status("Сохраняю…");
		try {
			const response = await fetch("/GoldSaucer/" + file, {
				method: "PUT", headers: {"Content-Type": "application/json", "X-DevTools": "gold", "If-Match": tag},
				body: JSON.stringify({body}),
			});
			if (!response.ok) throw Error(await response.text());
			source = GSArticle.replace(source, body);
			tag = response.headers.get("ETag");
			original = body;
			typing = null;
			status("Сохранено · Предыдущая версия в разделе «Копии»", "ok");
		} catch (error) {
			status(error.message, "error");
		} finally {
			busy = false;
			controls();
		}
	}

	$("import").onclick = () => $("upload").click();
	$("upload").onchange = async () => {
		const input = $("upload").files[0];
		$("upload").value = "";
		if (!input) return;
		try {
			const html = await input.text();
			const article = GSArticle.split(html);
			if (dirty() && !confirm("Заменить текущий черновик импортированной статьёй?")) return;
			if (tag) {
				const imported = input.name.replace(/(?: \(\d+\)|-draft)\.html$/, ".html");
				if (imported !== file) throw Error("Сначала откройте статью " + imported + " в списке");
				if (!confirm("Импортировать содержимое в " + file + "? Проверьте отличия перед записью.")) return;
				change(article.body.replaceAll("\r\n", "\n"), 0);
			} else install(input.name, html, null, null);
		} catch (error) {
			status(error.message, "error");
		}
	};

	$("download").onclick = () => {
		const a = make("a");
		a.href = URL.createObjectURL(new Blob([GSArticle.replace(source, body)], {type: "text/html;charset=utf-8"}));
		a.download = file;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1500);
	};
	$("page").onchange = () => open($("page").value);
	$("refresh").onclick = () => open(file, true);
	$("search").oninput = outline;
	$("prev").onclick = () => swap(-1);
	$("next").onclick = () => swap(1);
	$("undo").onclick = () => travel(history, redo);
	$("redo").onclick = () => travel(redo, history);
	$("add").onclick = () => $("library").showModal();
	$("remove").onclick = () => {
		const block = blocks[index];
		if (confirm("Удалить блок «" + title(block) + "»?")) change(body.slice(0, block.from) + body.slice(block.to));
	};
	$("preview").onclick = () => { draw($("document"), body); $("full").showModal(); };
	$("save").onclick = review;
	$("confirm").onclick = save;
	$("visual").onclick = () => {
		if (pending && !confirm("Сбросить неприменённые изменения блока?")) return;
		pending = false;
		render();
		status(dirty() ? "Есть несохранённые правки" : "Нет изменений");
	};
	$("html").onclick = () => { if (!pending) tab(true); };
	$("code").oninput = () => {
		pending = $("code").value !== selected();
		status(pending ? "Примените HTML блока" : "HTML блока не изменён");
		controls();
	};
	$("apply").onclick = () => {
		const block = blocks[index];
		change(body.slice(0, block.from) + $("code").value + body.slice(block.to));
	};
	$("revert").onclick = $("visual").onclick;
	for (const button of document.querySelectorAll("[data-close]")) button.onclick = () => button.closest("dialog").close();
	window.isCurrentArticle = (url, version) => url !== "/GoldSaucer/" + file || version === tag;
	window.addEventListener("devtools:before-reload", e => { if (dirty() || busy) e.preventDefault(); });
	window.addEventListener("beforeunload", e => {
		if (dirty()) { e.preventDefault(); e.returnValue = true; }
	});
	window.addEventListener("keydown", e => {
		if ((e.metaKey || e.ctrlKey) && e.code === "KeyS") {
			e.preventDefault();
			if (!$("save").disabled && !document.querySelector("dialog[open]")) review();
		}
	});
	$("page").replaceChildren();
	open(null, true);
})();
