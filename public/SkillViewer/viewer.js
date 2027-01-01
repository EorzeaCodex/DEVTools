const output = document.getElementById("output");
const query = document.getElementById("query");
const profession = document.getElementById("profession");
const statusLabel = document.getElementById("status");
const copyStatus = document.getElementById("copy-status");
const retry = document.getElementById("retry");
const toggleGroups = document.getElementById("toggle-groups");
const expanded = new Set();
let options = [];
const setProfession = createJobPicker(profession, value => {
	setProfession(value);
	render();
}, {entries: () => options, special: {value: "", label: "Все профессии"}});

// В каталоге встречаются как имена, так и коды. Фильтруем по исходному значению.
function catalogJobs(groups) {
	const normalize = name => name.toLowerCase().replace(/[^a-z0-9а-яё]/gi, "");
	const names = new Map();
	for (const job of jobOptions()) {
		for (const name of [job.code, job.name, jobName(job), job.code + jobName(job)]) {
			names.set(normalize(name), job);
		}
	}
	const catalog = new Map();
	for (const {job: value, skills} of groups) {
		const job = names.get(normalize(value));
		const key = job?.code || value;
		if (!catalog.has(key)) {
			const info = job || {label: value, role: "Other"};
			catalog.set(key, {...info, value, skills: []});
		}
		catalog.get(key).skills.push(...skills);
	}
	return [...catalog.values()];
}

async function copyIcon(url, name) {
	try {
		await navigator.clipboard.writeText(url);
		copyStatus.textContent = "Ссылка скопирована · " + name;
	} catch {
		window.prompt("Скопируйте ссылку на иконку", url);
	}
}

function makeTile(skill) {
	const tile = document.createElement("button");
	tile.className = "icon-tile";
	const image = document.createElement("img");
	image.alt = "";
	image.loading = "lazy";
	const src = getIconUrl(skill.icon);
	if (src) image.src = src;
	const info = document.createElement("span");
	info.textContent = skill.skill;
	const level = document.createElement("small");
	level.textContent = skill.level;
	info.append(level);
	tile.append(image, info);
	const link = publicIconUrl(skill.icon);
	tile.disabled = !link;
	tile.title = (link ? "Копировать ссылку · " : "Нет адреса иконки · ") + skill.skill;
	tile.onclick = () => copyIcon(link, skill.skill);
	return tile;
}

function updateToggle() {
	toggleGroups.disabled = !output.childElementCount;
	toggleGroups.textContent = output.querySelector("details[open]") ? "Свернуть все" : "Развернуть все";
}

toggleGroups.onclick = () => {
	const open = !output.querySelector("details[open]");
	for (const group of output.children) group.open = open;
};

function makeGroup(job, matches, filtered) {
	const group = document.createElement("details");
	group.className = "icon-group";
	const heading = document.createElement("summary");
	if (job.code) heading.append(jobImage(job.code));
	heading.append(jobName(job));
	if (job.code) {
		const badge = document.createElement("small");
		badge.textContent = job.code;
		heading.append(badge);
	}
	const count = document.createElement("span");
	count.className = "count";
	count.textContent = matches.length;
	heading.append(count);
	group.append(heading);

	group.ontoggle = () => {
		if (!group.isConnected) return;
		if (!filtered) {
			if (group.open) expanded.add(job.value);
			else expanded.delete(job.value);
		}
		// Не запрашиваем иконки до первого раскрытия профессии.
		if (group.open && group.childElementCount === 1) {
			const grid = document.createElement("div");
			grid.className = "skills-grid";
			grid.append(...matches.map(makeTile));
			group.append(grid);
		}
		updateToggle();
	};
	group.open = filtered || expanded.has(job.value);
	return group;
}

function render() {
	const term = query.value.trim().toLowerCase();
	const list = document.createDocumentFragment();
	let total = 0;
	const filtered = Boolean(term || profession.value);
	for (const job of options) {
		if (profession.value && profession.value !== job.value) continue;
		const matches = job.skills.filter(item => item.skill.toLowerCase().includes(term));
		if (!matches.length) continue;
		list.append(makeGroup(job, matches, filtered));
		total += matches.length;
	}
	output.replaceChildren(list);
	updateToggle();
	statusLabel.textContent = total ? "Найдено умений · " + total : "Умений не найдено. Измените запрос или профессию.";
}

async function loadSkills() {
	retry.hidden = true;
	query.disabled = profession.disabled = true;
	statusLabel.textContent = "Загрузка умений…";
	try {
		const response = await fetch(cdnUrl(CONFIG.CDN.SEARCH));
		if (!response.ok) throw new Error("HTTP " + response.status);
		const groups = await response.json();
		if (!groups.length) throw new Error("Список пуст");
		options = catalogJobs(groups);
		setProfession(options.some(job => job.value === profession.value) ? profession.value : "");
		render();
		query.disabled = profession.disabled = false;
	} catch (error) {
		statusLabel.textContent = "Не удалось загрузить каталог. " + error.message;
		retry.hidden = false;
	}
}

query.addEventListener("input", render);
retry.onclick = loadSkills;
loadSkills();
