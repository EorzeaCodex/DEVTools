"use strict";

// Разбираем только разметку статей Gold Saucer. Позиции нужны для точечных
// замен без пересборки документа браузером и потери комментариев и отступов.
const GSArticle = (() => {
	const tags = new Set("div h2 h3 h4 h5 p span a img br i strong ul li table thead tbody tr th td".split(" "));
	const attributes = new Set("class id alt title colspan rowspan href src".split(" "));
	const error = message => { throw Error(message); };

	function split(source) {
		const start = /<!--[\s\S]*?-->|<div\s+class="gs_wrapper"\s*>/g;
		let wrapper;
		do { wrapper = start.exec(source); } while (wrapper?.[0].startsWith("<!--"));
		if (!wrapper) error("Не найден контейнер gs_wrapper");
		const from = start.lastIndex;
		const divs = /<!--[\s\S]*?-->|<\/?div\b[^>]*>/gi;
		divs.lastIndex = from;
		let depth = 1, match;
		while ((match = divs.exec(source))) {
			if (match[0].startsWith("<!--")) continue;
			depth += match[0][1] === "/" ? -1 : 1;
			if (!depth) return {head: source.slice(0, from), body: source.slice(from, match.index), tail: source.slice(match.index)};
		}
		error("Контейнер gs_wrapper не закрыт");
	}

	function parse(body) {
		const blocks = [], stack = [], fields = [], ids = [];
		const tokens = /<!--[\s\S]*?-->|<\/?[\w-]+\b[^<>]*>|[^<]+/gy;
		let match, pos = 0;
		while ((match = tokens.exec(body))) {
			const raw = match[0], start = match.index;
			pos = tokens.lastIndex;
			if (raw.startsWith("<!--")) {
				if (/--|^>/.test(raw.slice(4, -3))) error("Проверьте HTML-комментарий");
				continue;
			}
			if (!raw.startsWith("<")) {
				if (!raw.trim()) continue;
				if (!stack.length) error("Текст должен быть внутри блока");
				const from = start + raw.length - raw.trimStart().length;
				fields.push({type: "text", tag: stack.at(-1).tag, from, to: from + raw.trim().length});
				continue;
			}
			const tag = raw.match(/^<\/?([\w-]+)/)[1];
			if (!tags.has(tag)) error("Недопустимый тег " + tag);
			if (raw.startsWith("</")) {
				const block = stack.pop();
				if (raw !== "</" + tag + ">" || block?.tag !== tag) error("Проверьте закрытие <" + (block?.tag || tag) + "> возле " + raw);
				block.to = pos;
				continue;
			}
			const attrs = {};
			const parts = /\s+([a-z]+)="([^"]*)"/gy;
			let offset = 1 + tag.length, attr;
			parts.lastIndex = offset;
			while ((attr = parts.exec(raw))) {
				const [, name, value] = attr;
				if (!attributes.has(name) || Object.hasOwn(attrs, name)) error("Недопустимый атрибут " + name);
				offset = parts.lastIndex;
				attrs[name] = value;
				if (name === "id") ids.push(value);
				if (["href", "src"].includes(name) && !/^(?:https:\/\/[a-z0-9.-]+\/|\/Assets\/images\/|#[\w-]*$)/i.test(value)) {
					error("Используйте HTTPS, путь /Assets/images/ или якорь");
				}
				if (["href", "src", "alt", "title"].includes(name)) {
					const to = start + offset - 1;
					fields.push({type: name, tag, from: to - value.length, to});
				}
			}
			if (!/^\s*\/?>$/.test(raw.slice(offset))) error("Проверьте атрибуты <" + tag + ">");
			const node = {tag, attrs, from: start, to: pos, children: []};
			(stack.at(-1)?.children || blocks).push(node);
			if (tag !== "br" && tag !== "img") stack.push(node);
		}
		if (pos !== body.length || stack.length) error("Проверьте разметку и закрывающие теги");
		return {blocks, fields, ids};
	}

	function replace(source, body) {
		const article = split(source);
		const before = parse(article.body);
		const after = parse(body);
		if (!after.blocks.length) error("Нельзя сохранить пустую статью");
		for (const id of before.ids) {
			if (!after.ids.includes(id)) error("Сохраните якорь #" + id);
		}
		for (const id of new Set(after.ids)) {
			const count = ids => ids.filter(value => value === id).length;
			if (count(after.ids) > Math.max(1, count(before.ids))) error("Повторяется id " + id);
		}
		if (article.body.includes("\r\n")) body = body.replace(/\r?\n/g, "\r\n");
		return article.head + body + article.tail;
	}
	return {split, parse, replace};
})();
if (typeof module !== "undefined") module.exports = GSArticle;
