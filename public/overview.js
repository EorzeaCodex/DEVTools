const roles = {
	Tank: "Танки",
	Healer: "Лекари",
	MeleeDPS: "Ближний бой",
	PhysicalDPS: "Дальний бой",
	MagicalDPS: "Магический бой",
	LimitedJob: "Ограниченные",
	Craft: "Ремесленники",
	Gathering: "Собиратели",
};

const groups = new Map();
for (const [code, job] of Object.entries(JOBS)) {
	if (!groups.has(job.role)) {
		const group = document.createElement("section");
		group.className = "role " + job.role;
		group.innerHTML = `<h3>${roles[job.role] || job.role}</h3><div></div>`;
		groups.set(job.role, group);
		document.getElementById("roles").append(group);
	}
	const link = document.createElement("a");
	const name = job.name.replace(/([a-z])([A-Z])/g, "$1 $2");
	link.title = name;
	link.setAttribute("aria-label", code + " · " + name);
	link.href = "/Page/" + code + ".html";
	link.target = "_blank";
	link.rel = "noopener";
	link.innerHTML = `<img width="30" height="30" src="/Assets/images/DoWDoM/Job/${code}.png" alt="">${code}`;
	groups.get(job.role).lastElementChild.append(link);
}

const query = document.getElementById("query");
function filterJobs() {
	const term = query.value.toLowerCase().replace(/\s/g, "");
	let total = 0;
	for (const section of groups.values()) {
		let found = 0;
		for (const link of section.querySelectorAll("a")) {
			const text = [section.firstElementChild.textContent, link.textContent, link.title].join(" ");
			link.hidden = !text.toLowerCase().replace(/\s/g, "").includes(term);
			if (!link.hidden) found++;
		}
		section.hidden = !found;
		total += found;
	}
	document.getElementById("total").textContent = total;
	document.getElementById("no-jobs").hidden = total > 0;
}
query.addEventListener("input", filterJobs);
filterJobs();

const statusLabel = document.getElementById("radius-status");
for (let i = 1; i <= 10; i++) {
	const code = "R" + i;
	const button = document.createElement("button");
	button.innerHTML = `<img src="/Assets/images/DoWDoM/Radius/${code}.png" alt="">${code}`;
	button.onclick = async () => {
		try {
			await navigator.clipboard.writeText(code);
			statusLabel.textContent = "Скопировано · " + code;
		} catch {
			statusLabel.textContent = "Скопируйте вручную · " + code;
		}
	};
	document.getElementById("radii").append(button);
}
