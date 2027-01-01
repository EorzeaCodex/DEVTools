"use strict";

const SkillData = (() => {
	const labels = {
		name: "Название умения", level: "Уровень", job_icon: "Класс", number: "Номер",
		job_class_01: "Роль 1", job_class_02: "Роль 2", job_class_03: "Роль 3",
		requires: "Требования", classification: "Тип", cast: "Применение", recast: "Восстановление",
		cost: "Стоимость", range: "Дальность", radius: "Радиус", radius_img: "Форма области",
		content: "Эффект", skill_icon: "Иконка умения", eorzeadb: "Задание на получение",
	};
	const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
	const isSkill = item => object(item) && Object.hasOwn(item, "name") && Object.hasOwn(item, "skill_icon");

	const radii = Array.from({length: 10}, (_, i) => "R" + (i + 1));
	const supportsMP = row => ["recast", "range", "radius_img"].every(field => Object.hasOwn(row, field));

	// Восстанавливаем стоимость перед дальностью, как в исходной базе.
	function setMP(row, value) {
		const next = {};
		for (const [field, text] of Object.entries(row)) {
			if (field === "range" && value !== undefined) next.cost = value;
			if (field !== "cost") next[field] = text;
		}
		return next;
	}

	function forJob(skill, code) {
		return Object.fromEntries(Object.entries(skill).map(([field, value]) => [field, object(value) ? value[code] : value]));
	}

	function check(field, value) {
		if (typeof value !== "string" || value.length > 24000 || /[\x00-\x1f]/.test(value)) return "Недопустимое значение";
		if (!value.trim()) return field === "eorzeadb" && !value ? "" : "Заполните поле";
		if (field === "name" && value.includes('"')) return "Используйте кавычки «ёлочки»";
		if ((field === "content" ? value.replace(/<br\s*\/?>/gi, "") : value).includes("<")) return "Для переноса строки используйте Enter. Другие теги запрещены";
		if (field === "skill_icon") {
			if (/^[\w-]+\.png$/i.test(value)) return "";
			if (/^\/Assets\/images\/[\w ./'()-]+\.(png|webp|jpe?g)$/i.test(value) && !value.includes("..")) return "";
			return "Укажите имя PNG на CDN или путь /Assets/images/…";
		}
		if (field === "eorzeadb" && !/^https:\/\/(?:eu|na|jp|de|fr)\.finalfantasyxiv\.com\/lodestone\/[^\s"<>\\]+$/i.test(value)) {
			return "Укажите ссылку на задание в Lodestone";
		}
		if (/^job_/.test(field) && !/^[a-z0-9_-]+$/i.test(value)) return "Проверьте код";
		if (field === "radius_img" && !radii.includes(value)) return "Выберите форму";
		if (["level", "number"].includes(field) && !/^\d+$/.test(value)) return "Введите число";
		return "";
	}

	function validate(data, original) {
		function sameKeys(next, prev) {
			if (!object(next) || Object.keys(next).length !== Object.keys(prev).length ||
				Object.keys(prev).some(k => !Object.hasOwn(next, k))) throw Error("Изменена структура базы умений");
		}
		sameKeys(data, original);
		for (const [key, prev] of Object.entries(original)) {
			const next = data[key];
			if (JSON.stringify(next) === JSON.stringify(prev)) continue;
			if (!isSkill(prev) || !isSkill(next)) throw Error("Нельзя менять служебные записи");
			const optional = {};
			if (!object(prev.eorzeadb)) optional.eorzeadb = "";
			if (supportsMP(prev)) optional.cost = "";
			sameKeys({...next, ...optional}, {...prev, ...optional});
			for (const [field, value] of Object.entries(next)) {
				const old = prev[field];
				if (value === old) continue;
				if (!Object.hasOwn(labels, field)) throw Error("Служебное поле " + field + " защищено");
				const verify = text => {
					const error = check(field, text);
					if (error) throw Error(key + " · " + labels[field] + " — " + error);
				};
				if (object(old)) {
					sameKeys(value, old);
					for (const code of Object.keys(old)) if (value[code] !== old[code]) verify(value[code]);
				} else verify(value);
			}
		}
	}

	// В синей магии номер заклинания одновременно является якорем карточки.
	function checkNumbers(data) {
		const seen = new Set();
		for (const [key, row] of Object.entries(data)) {
			if (!/^Action \d+$/.test(key) || row?.number == null) continue;
			const number = Number(row.number);
			if (!Number.isSafeInteger(number) || number < 1 || seen.has(number)) throw Error("Проверьте номер заклинания " + key);
			seen.add(number);
		}
	}

	function serialize(data, source) {
		const indent = source.match(/\n([ \t]+)"/)?.[1] || "\t";
		const eol = source.includes("\r\n") ? "\r\n" : "\n";
		const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
		return bom + JSON.stringify(data, null, indent).replaceAll("\n", eol) + (source.endsWith("\n") ? eol : "");
	}

	return {labels, radii, supportsMP, setMP, isSkill, forJob, check, validate, checkNumbers, serialize};
})();

if (typeof module !== "undefined") module.exports = SkillData;
