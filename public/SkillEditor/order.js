"use strict";

// В черновике записи адресуются исходными ключами. Новые номера вычисляем
// от исходного состояния за один проход, в том числе при обмене двух строк.
const SkillOrder = (() => {
	const section = key => key.replace(/ \d+$/, "");
	const keys = data => Object.keys(data).filter(key => typeof data[key] === "object" && data[key]?.name != null && data[key]?.skill_icon != null);

	// Временный ключ существует только в черновике. На диске остаются обычные номера.
	function insert(data, template, key, row) {
		const prefix = section(template);
		if (!Object.hasOwn(data, template) || prefix === template || !keys(data).includes(template) ||
			Object.hasOwn(data, key) || !key.startsWith(prefix + " ") || !/^1\d{6}$/.test(key.slice(prefix.length + 1))) {
			throw Error("Проверьте раздел и образец нового умения");
		}
		const entries = Object.entries(data);
		const last = entries.findLastIndex(([k]) => section(k) === prefix);
		entries.splice(last + 1, 0, [key, row]);
		return Object.fromEntries(entries);
	}

	function newRow(template, options = {}) {
		const {name, content, copy = false, number, code} = options;
		const row = structuredClone(template);
		delete row.id;
		if (typeof row.classification === "string") row.classification = row.classification.replace(/<$/, "");
		if (typeof row.eorzeadb === "string") delete row.eorzeadb;
		const set = (field, value) => {
			if (!Object.hasOwn(row, field)) return;
			if (typeof row[field] === "object") {
				for (const job of Object.keys(row[field])) row[field][job] = value;
			} else row[field] = value;
		};
		set("eorzeadb", "");
		if (!copy) {
			set("skill_icon", "/Assets/images/icon/icon-32x32.png");
			set("level", "1");
			if (code) set("job_icon", code);
			set("cast", "Мгновенная");
			set("recast", "—");
			set("cost", "-");
			set("range", "0y");
			set("radius", "0y");
			set("radius_img", "R1");
		}
		set("name", name ?? "");
		set("content", content ?? "");
		set("number", String(number ?? 1));
		return row;
	}

	function validateNew(row, {check, labels}) {
		for (const [field, value] of Object.entries(row)) {
			for (const text of typeof value === "object" && value ? Object.values(value) : [value]) {
				const issue = check(field, text);
				if (issue) throw Error((labels[field] || field) + " — " + issue);
			}
		}
	}

	function move(order, key, position) {
		const group = order.filter(k => section(k) === section(key));
		if (!group.includes(key) || !Number.isInteger(position) || position < 0 || position >= group.length) {
			throw Error("Позиция вне раздела");
		}
		group.splice(group.indexOf(key), 1);
		group.splice(position, 0, key);
		let i = 0;
		return order.map(k => section(k) === section(key) ? group[i++] : k);
	}

	function arrange(data, order, stable = false) {
		const all = keys(data);
		const known = new Set(all);
		if (!Array.isArray(order) || order.some(k => !known.has(k)) || new Set(order).size !== order.length) {
			throw Error("Проверьте список ключей умений");
		}
		if (!order.length && all.length) throw Error("Оставьте хотя бы одно умение");
		const remaining = new Set(order);
		const slots = all.filter(k => remaining.has(k));
		// В общей базе ролей закреплённые ключи нельзя сдвигать при удалении.
		if (stable && slots.some((k, i) => k !== order[i])) throw Error("Порядок ролевых умений определяет ядро");
		const numbering = new Map(), mapping = new Map(), changes = new Map();
		for (const [i, key] of order.entries()) {
			const group = section(key);
			if (section(slots[i]) !== group) throw Error("Нельзя перемещать умения между разделами");
			if (stable && !/ 1\d{6}$/.test(key)) {
				mapping.set(key, key);
				continue;
			}
			if (stable && !numbering.has(group)) {
				const ids = all.filter(k => section(k) === group && !/ 1\d{6}$/.test(k)).map(k => Number(k.split(" ").at(-1)));
				numbering.set(group, Math.max(0, ...ids));
			}
			if (group === key) {
				mapping.set(key, key);
				continue;
			}
			const n = (numbering.get(group) || 0) + 1;
			numbering.set(group, n);
			mapping.set(key, group + " " + String(n).padStart(2, "0"));
		}
		for (const k of all) if (mapping.get(k) !== k) changes.set(k, mapping.get(k) ?? null);
		const result = [];
		let i = 0;
		for (const [key, row] of Object.entries(data)) {
			if (!known.has(key)) result.push([key, row]);
			else if (remaining.has(key)) {
				const source = order[i++];
				result.push([mapping.get(source), data[source]]);
			}
		}
		const output = Object.fromEntries(result);
		if (Object.keys(output).length !== result.length) throw Error("Новый номер совпал со служебным ключом");
		return {output, changes, mapping};
	}
	return {keys, section, insert, newRow, validateNew, move, arrange};
})();

if (typeof module !== "undefined") module.exports = SkillOrder;
