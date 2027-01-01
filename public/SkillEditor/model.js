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

	// В общей базе MIN/BTN ещё встречаются названия и иконки одной профессии для обеих.
	const gatheringNames = {
		BTN: new Map([
			["Mountaineer's Gift I", "Pioneer's Gift I"],
			["Brazen Prospector", "Brazen Woodsman"],
			["Meticulous Prospector", "Meticulous Woodsman"],
		]),
		MIN: new Map([
			["Brazen Woodsman", "Brazen Prospector"],
			["Meticulous Woodsman", "Meticulous Prospector"],
		]),
	};
	const gatheringFolder = "/Assets/images/DoHDoL/SkillJob/Gathering/";
	const botanistIcons = new Map([
		// Sneak, Gift I, The Twelve's Bounty и три ранга Enhanced Twelve's Bounty.
		["857ec6bb92c1ba7fbd2f9e4ed9488da157549645", "3214e41ea878c3a323f44365dd82d7fabf054ee4"],
		["17b81385fde3996f5dceec7f69eb6ed921724987", "e7de52995784d0ed4e970d9be795faf5c3eee03a"],
		["bb72a73a8e85e73c677498bc89a2067a12369ee0", "adcd601ab122ddbda4cd52930a3ebf7c8d6cd3db"],
		["5b97ef539c4e2ef7afb85e0eac9357bd3573e402", "c4e0a376d7815ddcc55c247ffff1432e5c9688bc"],
		["14602e003f3c1e2bbe86ab7f9b52c36724987b1b", "2829e0a1c9ece58298484521c02318d5ea47824b"],
		["d6918b648c805c0f0dea6ab00ba5a708fc52d017", "69f2d65c7a525922944f634e39947f1d4888b293"],
	].map(([from, to]) => [gatheringFolder + from + ".png", gatheringFolder + to + ".png"]));

	// В списке и карточке индивидуальные поля и ручные правки имеют приоритет.
	function previewForJob(skill, code, original) {
		if (!original || (code !== "MIN" && code !== "BTN")) return skill;
		const shown = {...skill};
		const names = gatheringNames[code];
		if (skill.name === original.name && names.has(skill.name)) shown.name = names.get(skill.name);
		if (code === "BTN" && skill.skill_icon === original.skill_icon && botanistIcons.has(skill.skill_icon)) {
			shown.skill_icon = botanistIcons.get(skill.skill_icon);
		}
		const content = object(original.content) ? original.content[code] : original.content;
		if (code === "BTN" && typeof content === "string" && skill.content === content) {
			shown.content = content.replace(/\b(?:Mountaineer's Gift I|Brazen Prospector|Meticulous Prospector)\b/g, name => names.get(name) ?? name);
		}
		return shown;
	}

	// Для меток списка сопоставляем показанное имя. Отметки проверки привязаны к исходному тексту.
	function guideForJob(row, code, original) {
		const local = forJob(row, code);
		const shown = previewForJob(local, code, original);
		if (shown === local) return local;
		return {...local, name: shown.name, skill_icon: shown.skill_icon, sourceName: local.name};
	}

	// У MIN и BTN даже общее прежде название может различаться после патча.
	function jobNameValue(previous, code, name) {
		if (object(previous)) return {...previous, [code]: name};
		if (previous === name || (code !== "MIN" && code !== "BTN")) return name;
		return {MIN: previous, BTN: previous, [code]: name};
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

	function validate(data, original, file) {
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
				if (field === "name" && file === "Gathering.json" && typeof old === "string" && object(value)) {
					sameKeys(value, {MIN: old, BTN: old});
					verify(value.MIN);
					verify(value.BTN);
				} else if (object(old)) {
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

	return {labels, radii, supportsMP, setMP, isSkill, forJob, previewForJob, guideForJob, jobNameValue, check, validate, checkNumbers, serialize};
})();

if (typeof module !== "undefined") module.exports = SkillData;
