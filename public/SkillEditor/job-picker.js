"use strict";

// В job_icon у низкоуровневых умений встречаются базовые классы.
function skillClasses() {
	const classes = {
		GLA: "Gladiator", MRD: "Marauder", CNJ: "Conjurer", PGL: "Pugilist",
		LNC: "Lancer", ROG: "Rogue", ARC: "Archer", THM: "Thaumaturge", ACN: "Arcanist",
	};
	return [
		...Object.entries(classes).map(([code, label]) => ({code, label, role: "Classes"})),
		...jobOptions(),
	];
}

function classInput(input, label) {
	const field = document.createElement("div");
	field.className = "class-field";
	const row = document.createElement("span"), button = document.createElement("button");
	row.className = "actions class-input";
	const setClass = createJobPicker(button, code => {
		input.value = code;
		input.dispatchEvent(new Event("input"));
	}, {entries: skillClasses, title: "Классы и профессии", compact: true});
	input.addEventListener("input", () => setClass(input.value));
	setClass(input.value);
	row.append(input, button);
	field.append(label, row);
	return field;
}
