"use strict";

// Сверяем расположение стрелок и пустых ячеек с готовыми схемами сайта.
function sameShape(part, template) {
	if (template === null) return part === null;
	if (Array.isArray(template)) {
		return Array.isArray(part) && template.length === part.length && template.every((v, i) => sameShape(part[i], v));
	}
	if (typeof template !== "object") return typeof part === typeof template;
	if (!part || typeof part !== "object" || Array.isArray(part)) return false;
	if (Object.hasOwn(template, "skill")) {
		return typeof part.skill === "string" && /^PVE Skill \d+$/.test(part.skill) && !(part.previous && part.alternate)
			&& Object.keys(part).every(k => ["skill", "previous", "alternate", "caption", "inline", "breakBeforeCaption"].includes(k))
			&& ["previous", "alternate", "caption"].every(k => !(k in part) || typeof part[k] === "string")
			&& ["inline", "breakBeforeCaption"].every(k => !(k in part) || typeof part[k] === "boolean");
	}
	return part.layout === template.layout && Object.keys(template).every(k => sameShape(part[k], template[k]))
		&& Object.keys(part).every(k => Object.hasOwn(template, k));
}

function validateReferences(value, keys) {
	if (!value || typeof value !== "object") return;
	if (Object.hasOwn(value, "skill")) {
		for (const field of ["skill", "previous", "alternate"]) {
			if (!Object.hasOwn(value, field)) continue;
			const ref = value[field];
			if (typeof ref !== "string" || !/^PVE Skill \d+$/.test(ref) || (keys && !keys.has(ref))) {
				throw new Error("Неизвестное умение в комбо: " + ref);
			}
			if (field !== "skill" && ref === value.skill) throw new Error(ref + " ссылается на себя в комбо.");
		}
	}
	for (const part of Object.values(value)) validateReferences(part, keys);
}

function validateCombo(data, original, keys) {
	const blocks = value => value.forms ?? value.combos;
	if (!data || !Array.isArray(blocks(data)) || !blocks(data).length || typeof data.title !== "string" || !data.title.trim() || Boolean(data.forms) !== Boolean(original.forms) || (data.forms && data.combos)) {
		throw new Error("Выберите файл комбо для текущей профессии.");
	}
	for (const key of ["title", "description", ...(original.forms ? ["subtitle"] : ["sequenceLabel", "effectLabel"])]) {
		if (typeof data[key] !== "string") throw new Error("Проверьте поле " + key);
	}
	if (Object.keys(data).some(key => key !== "note" && !Object.hasOwn(original, key))) throw new Error("Неизвестное поле комбо");
	if (data.note != null && typeof data.note !== "string") throw new Error("Проверьте поле note");
	if (original.forms && !sameShape(data.arrow, original.arrow)) throw new Error("Проверьте стрелки между формами.");
	validateReferences(blocks(data), keys);
	blocks(data).forEach((block, i) => {
		if (!blocks(original).some(t => sameShape(block, t))) throw new Error("Неизвестная схема в блоке " + (i + 1));
	});
}

if (typeof module !== "undefined") module.exports = {validateCombo, validateReferences};
