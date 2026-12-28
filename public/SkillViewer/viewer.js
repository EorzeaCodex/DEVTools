const output = document.getElementById("output");
const query = document.getElementById("query");
const profession = document.getElementById("profession");
const statusLabel = document.getElementById("status");
const copyStatus = document.getElementById("copy-status");
const retry = document.getElementById("retry");
let groups = [], options = [];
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
	const values = new Set(groups.map(group => group.job));
	return [...values].map(value => {
		const job = names.get(normalize(value));
		return job ? {...job, value} : {value, label: value, role: "Other"};
	});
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
	image.src = getIconUrl(skill.icon);
	const info = document.createElement("span");
	info.textContent = skill.skill;
	const level = document.createElement("small");
	level.textContent = skill.level;
	info.append(level);
	tile.append(image, info);
	tile.title = "Копировать ссылку · " + skill.skill;
	tile.onclick = () => copyIcon(image.src, skill.skill);
	return tile;
}

function render() {
	const term = query.value.trim().toLowerCase();
	const list = document.createDocumentFragment();
	let total = 0;
	for (const {job, skills} of groups) {
		if (profession.value && profession.value !== job) continue;
		const matches = skills.filter(item => item.skill.toLowerCase().includes(term));
		if (!matches.length) continue;
		const section = document.createElement("section");
		section.className = "panel";
		const heading = document.createElement("h2");
		heading.textContent = job;
		const grid = document.createElement("div");
		grid.className = "skills-grid";
		grid.append(...matches.map(makeTile));
		section.append(heading, grid);
		list.append(section);
		total += matches.length;
	}
	output.replaceChildren(list);
	statusLabel.textContent = total ? "Найдено умений · " + total : "Умений не найдено. Измените запрос или профессию.";
}

async function loadSkills() {
	retry.hidden = true;
	query.disabled = profession.disabled = true;
	statusLabel.textContent = "Загрузка умений…";
	try {
		const response = await fetch(cdnUrl(CONFIG.CDN.SEARCH));
		if (!response.ok) throw new Error("HTTP " + response.status);
		groups = await response.json();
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
