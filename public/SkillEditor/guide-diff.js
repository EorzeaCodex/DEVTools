"use strict";

const GuideDiff = (() => {
	const shared = group => ["Role Action", "Role Traits", "PVP Actions", "PVP Role Action"].includes(group);
	const nameOf = row => (row.name ?? "").normalize("NFKC").replace(/[‘’ʼ\x60]/g, "'").trim().replace(/\s+/g, " ").toLowerCase();
	const file = url => url?.split(/[?#]/)[0].split("/").pop();
	const shapes = {
		"bp6MGINkQrmc56o57kb0tsoeJk.png": "R1", "fxM1grTWkjBM28iusm62Gpsp0A.png": "R2",
		"lpBSrpFtDDWYgWcI14YiiUjOH8.png": "R3", "a5c_l_0ZpkmqQvwvFezHgNBi8c.png": "R4",
		"_08SnQEaLvSIdYVBCfq51qmc68.png": "R6", "qm_15mCgyakbPIAOZ_kAclfNGQ.png": "R10",
	};
	// Один и тот же значок FFXIV Lodestone хранится в DB под коротким кодом.
	function shapeCode(row) {
		const value = row?.radius_img || file(row?.shape);
		if (/^R(?:10|[1-9])(?:\.png)?$/i.test(value)) return value.split(".")[0].toUpperCase();
		return Object.hasOwn(shapes, value) ? shapes[value] : undefined;
	}

	const types = {Weaponskill: "Боевой навык", Ability: "Способность", Spell: "Заклинание", "DoL Ability": "DoL способность"};
	const numberPattern = /\d+(?:[.,\u00a0]\d+)*/g;
	const numbers = s => (s?.match(numberPattern) || []).map(x => x.replace(/,(\d{3})\b/g, "$1").replace(/\u00a0/g, "").replace(",", "."));

	// Пропущенное число не должно сдвигать подсветку всех следующих значений.
	function changedNumbers(left, right) {
		const a = numbers(left), b = numbers(right);
		const removed = new Set(a.keys()), added = new Set(b.keys());
		const keep = (i, j) => { removed.delete(i); added.delete(j); };
		if (a.length === b.length || a.length * b.length > 250000) {
			for (let i = 0; i < a.length; i++) if (a[i] === b[i]) keep(i, i);
		} else if (a.length && b.length) {
			const lengths = Array.from({length: a.length + 1}, () => new Uint16Array(b.length + 1));
			for (let i = a.length - 1; i >= 0; i--) {
				for (let j = b.length - 1; j >= 0; j--) {
					lengths[i][j] = a[i] === b[j] ? 1 + lengths[i + 1][j + 1]
						: Math.max(lengths[i + 1][j], lengths[i][j + 1]);
				}
			}
			for (let i = 0, j = 0; i < a.length && j < b.length;) {
				if (a[i] === b[j]) keep(i++, j++);
				else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
				else j++;
			}
		}
		return [removed, added];
	}
	const time = value => value === "Instant" ? "Мгновенная" : value?.replace(/(\d)s$/, "$1 сек.");
	function comparable(row) {
		const type = row.classification?.replace(/<$/, "").replace(/([Cc])пособность$/, (_, c) => c === "C" ? "Способность" : "способность");
		return {...row, classification: types[type] || type,
			cast: time(row.cast), recast: time(row.recast), radius_img: shapeCode(row)};
	}

	const classes = {Gladiator: "GLA", Marauder: "MRD", Conjurer: "CNJ", Arcanist: "ACN", Pugilist: "PGL",
		Lancer: "LNC", Archer: "ARC", Thaumaturge: "THM", Rogue: "ROG"};

	// Передаём ядру только известные коды профессий, классов и ролей.
	function ownerIcons(owners, jobs) {
		const names = (owners || "").replace(/\s+/g, "").split(",");
		const roles = ["Tank", "Healer", "MeleeDPS", "PhysicalRangedDPS", "MagicalRangedDPS"];
		const icons = {};
		let count = 0;
		for (const name of names) {
			if (Object.hasOwn(classes, name)) return {job_icon: classes[name]};
			const job = Object.keys(jobs).find(code => code === name || jobs[code].name === name);
			if (job) return {job_icon: job};
			if (roles.includes(name) && count < 3) icons["job_class_0" + (++count)] = name;
		}
		return icons;
	}

	function imported(row, code) {
		return {...comparable(row), job_icon: Object.hasOwn(classes, row.owners) ? classes[row.owners] : code,
			content: (row.content || "").replaceAll("\n", "<br>")};
	}

	function differences(a, b, history) {
		if (history) {
			const fields = new Set([...Object.keys(a), ...Object.keys(b)]);
			for (const key of ["skill_icon", "shape", "radius_img"]) fields.delete(key);
			const changes = [...fields].filter(k => a[k] !== b[k]);
			if (shapeCode(a) !== shapeCode(b)) changes.push("radius_img");
			return changes;
		}
		const local = comparable(a), remote = comparable(b);
		const fields = ["name", "level", "classification", "cast", "recast", "range", "radius", "cost", "radius_img"];
		const norm = value => String(value ?? "").toLowerCase().replace(/[\s—–-]/g, "").replace(",", ".").replace(/\.$/, "");
		// Прочерк в столбце GP или CP соответствует нулевой стоимости.
		if (/^0\s*(GP|CP)$/i.test(local.cost) && /^[-–—]$/.test(remote.cost)) remote.cost = local.cost;
		const changes = fields.filter(k => remote[k] != null &&
			(k === "name" ? nameOf(local) !== nameOf(remote) : norm(local[k]) !== norm(remote[k])));
		if (numbers(a.content).join(" ") !== numbers(b.content).join(" ")) changes.push("numbers");
		return changes;
	}

	// Для уникальных пар возрастающая подпоследовательность исходных позиций
	// даёт LCS. При равной длине предпочитаем неподвижные строки.
	function stationary(pairs) {
		const best = [];
		let end = -1;
		for (const [i, pair] of pairs.entries()) {
			const score = pairs.length + 1 + Number(pair.from === pair.to);
			best.push({score, prev: -1});
			for (let j = 0; j < i; j++) {
				if (pairs[j].from < pair.from && best[j].score + score > best[i].score) {
					best[i] = {score: best[j].score + score, prev: j};
				}
			}
			if (end < 0 || best[i].score > best[end].score) end = i;
		}
		const fixed = new Set();
		for (; end >= 0; end = best[end].prev) fixed.add(pairs[end]);
		return fixed;
	}

	// Номер строки меняется при перестановке. Отметка относится к конкретной паре текстов.
	function sameSkill(a, b) {
		return a.group === b.group && a.name === b.name && a.level === b.level;
	}

	function updateFields(pair, local, reviews = []) {
		const {b, group, kind} = pair;
		pair.fields = differences(local, b);
		pair.review = null;
		pair.reviewed = false;
		if (!group || kind === "review" || !pair.fields.includes("numbers") || !local.content || !b.content) return;
		const review = {group, name: b.name, level: b.level || "", local: local.content, remote: b.content};
		pair.review = review;
		pair.reviewed = reviews.some(r => sameSkill(r, review) && r.local === review.local && r.remote === review.remote);
		if (pair.reviewed) pair.fields = pair.fields.filter(field => field !== "numbers");
	}

	function compare(local, remote, history = false, group, reviews) {
		const left = local.map((a, i) => ({a, from: i + 1}));
		const right = remote.map((b, i) => ({b, to: i + 1}));
		const used = new Set();
		function pairBy(identity, suspect = false) {
			const group = (rows, field) => {
				const result = new Map();
				for (const row of rows) {
					const id = identity(row[field]);
					if (!id) continue;
					if (!result.has(id)) result.set(id, []);
					result.get(id).push(row);
				}
				return result;
			};
			const available = group(left.filter(x => !used.has(x)), "a");
			const pending = group(right.filter(x => !x.a), "b");
			for (const [id, rows] of pending) {
				const found = available.get(id);
				if (rows.length === 1 && found?.length === 1) {
					Object.assign(rows[0], found[0], {suspect: suspect && nameOf(found[0].a) !== nameOf(rows[0].b)});
					used.add(found[0]);
				}
			}
		}
		// После объединения рангов старое имя может остаться у другого уровня.
		// Совпадение серии и уровня без точного имени требует ручной проверки.
		pairBy(row => row.level && nameOf(row) + "|" + row.level);
		pairBy(row => row.level && nameOf(row).replace(/ (?:ii|iii|iv|v|vi|vii|viii|ix|x)$/, "") + "|" + row.level, true);
		pairBy(nameOf);
		pairBy(row => file(row.skill_icon) && nameOf(row) + "|" + file(row.skill_icon));
		pairBy(row => file(row.skill_icon), true);
		// В общей базе MIN/BTN у одной позиции могут различаться и имя, и иконка.
		if (!history && group === "Action" && left.length === right.length) {
			for (const [i, row] of right.entries()) {
				const candidate = left[i];
				if (row.a || used.has(candidate) || !row.b.level || !/ GP$/.test(row.b.cost) || !numbers(row.b.content).length) continue;
				const fields = differences(candidate.a, row.b);
				if (fields.length !== 1 || fields[0] !== "name") continue;
				Object.assign(row, candidate, {suspect: true});
				used.add(candidate);
			}
		}
		const rows = right.slice();
		for (const row of left) if (!used.has(row)) rows.splice(row.from - 1, 0, row);
		const fixed = stationary(right.filter(x => x.a && !x.suspect));
		for (const row of rows) {
			const {a, b, from, to} = row;
			const duplicate = (!a || !b) && rows.filter(x => (!x.a || !x.b) && nameOf(x.a || x.b) === nameOf(a || b)).length > 1;
			row.kind = row.suspect || duplicate ? "review" : !a ? "add" : !b ? "remove"
				: !fixed.has(row) ? "move" : from !== to ? "shift" : "same";
			if (!a || !b) row.fields = [];
			else if (history) row.fields = differences(a, b, true);
			else {
				row.group = group;
				updateFields(row, a, reviews);
			}
		}
		return rows;
	}
	// Связь со строкой редактора сохраняется при перестановке ключей в черновике.
	function indexByKey(order, data, tables, reviews, resolve = row => row) {
		const pairs = new Map(), sections = new Map();
		for (const key of order) {
			const group = key.startsWith("RT ") ? "Role Traits" : key.replace(/ \d+$/, "");
			if (!tables[group]) continue;
			if (!sections.has(group)) sections.set(group, []);
			sections.get(group).push({...resolve(data[key], key), key});
		}
		for (const [group, local] of sections) {
			for (const pair of compare(local, tables[group], false, group, reviews)) {
				if (pair.a) pairs.set(pair.a.key, pair);
			}
		}
		return pairs;
	}

	function marker(pair, labels) {
		if (!pair || (pair.kind === "same" && !pair.fields.length)) return null;
		const reason = {
			move: "Перенос", shift: "Сдвиг", review: "Проверь пару", remove: "Нет на сайте FFXIV Lodestone",
		}[pair.kind];
		const details = pair.fields.map(field => field === "numbers" ? "Числа в эффекте" : labels[field] || field);
		if (reason) details.unshift(pair.to && pair.from !== pair.to ? reason + " · " + pair.from + " → " + pair.to : reason);
		const type = pair.kind === "same" || (pair.kind === "shift" && pair.fields.length) ? "change" : pair.kind;
		const badge = {change: "FFXIV Lodestone", move: "FFXIV Lodestone ↕", shift: "FFXIV Lodestone →", review: "FFXIV Lodestone ?", remove: "FFXIV Lodestone −"}[type];
		return {type, badge, title: "FFXIV Lodestone · " + details.join(" · ")};
	}

	return {compare, differences, sameSkill, updateFields, shapeCode, indexByKey, marker, shared, imported, ownerIcons, numberPattern, changedNumbers};
})();

if (typeof module !== "undefined") module.exports = GuideDiff;
