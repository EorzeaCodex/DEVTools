"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createServer} = require("../server");
const {replaceFile, createBackups} = require("../src/backups");
const GSArticle = require("../public/GSEditor/article");

function fixture(t) {
	const root = fs.mkdtempSync(path.resolve(__dirname, "../.test-audit-"));
	t.after(() => fs.rmSync(root, {recursive: true, force: true}));
	const put = (name, data) => {
		const file = path.join(root, name);
		fs.mkdirSync(path.dirname(file), {recursive: true});
		fs.writeFileSync(file, data);
		return file;
	};
	put("Assets/js/config.js", "");
	put("index.html", "page");
	return {root, put};
}

async function instance(t) {
	const {root, put} = fixture(t);
	const server = createServer({website: root, cdn: root, liveReload: false}, root);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	return {put, origin, request: (url, opts) => fetch(origin + url, opts)};
}

test("Local API checks browser origin for reads and serves only public CDN data", async t => {
	const {request, origin, put} = await instance(t);
	put("data/notes.json", "{}");
	put("data/icons/notes.json", "{}");
	put("data/icons/skill.png", "ok");
	assert.equal((await request("/CDN/data/icons/skill.png")).status, 200);
	assert.equal((await request("/__dev/backups", {headers: {origin}})).status, 200);
	assert.equal((await request("/__dev/backups", {headers: {origin: "https://example.org"}})).status, 403);
	assert.equal((await request("/__dev/backups", {headers: {"Sec-Fetch-Site": "cross-site"}})).status, 403);
	assert.equal((await request("/CDN/data/notes.json")).status, 404);
	assert.equal((await request("/CDN/data/icons/notes.json")).status, 404);
});

test("Editor script policy covers every tool, without changing preview pages", async t => {
	const {request} = await instance(t);
	for (const url of ["/", "/SkillEditor", "/ComboEditor", "/Backups", "/JobManager", "/GlobalSearch", "/GSEditor", "/GSEditor/builder", "/SkillViewer"]) {
		const res = await request(url);
		assert.equal(res.status, 200);
		const csp = res.headers.get("content-security-policy") || "";
		assert.match(csp, /script-src 'self'(?:;|$)/, url);
		assert.match(csp, /base-uri 'self'/);
		assert.doesNotMatch(await res.text(), /\son\w+=["']/);
	}
	assert.equal((await request("/index")).headers.get("content-security-policy"), null);
});

test("Failed writes discard partial files while preserving the original", t => {
	const {root} = fixture(t);
	const file = path.join(root, "index.html");
	const before = fs.readdirSync(root);
	const write = fs.writeFileSync;
	t.mock.method(fs, "writeFileSync", (dest, data, opts) => {
		write(dest, data.slice(0, 1), opts);
		throw Error("test write error");
	});
	assert.throws(() => replaceFile(file, "replacement"), /test write error/);
	assert.equal(fs.readFileSync(file, "utf8"), "page");
	assert.deepEqual(fs.readdirSync(root), before);
});

test("Backups reject inconsistent manifests and duplicate file records", async t => {
	const {root} = fixture(t);
	const backups = createBackups(root, root);
	const entry = backups.snapshot(["index.html"], "manual");
	const store = path.join(root, "temp/backups");
	const file = path.join(store, fs.readdirSync(store)[0], entry.id, "manifest.json");
	const url = "/__dev/backups/preview?id=" + entry.id + "&name=index.html";
	for (const files of [[{...entry.files[0], size: 100}], [...entry.files, ...entry.files]]) {
		fs.writeFileSync(file, JSON.stringify({...entry, files}));
		await assert.rejects(backups.handle({method: "GET", url}, {setHeader() {}, end() {}}, "/__dev/backups/preview"), {status: 409});
	}
});

test("Gold Saucer builder and article editor share link and image rules", () => {
	assert.equal(GSArticle.validUrl("href", "#rules"), true);
	assert.equal(GSArticle.validUrl("href", "https://example.org/page?x=1&y=2"), true);
	assert.equal(GSArticle.validUrl("src", "/Assets/images/GoldSaucer/star.png"), true);
	for (const value of ["#rules", "http://example.org/image", "file:///image", "/Assets/images/../other", "https://invalid host/path"]) {
		assert.equal(GSArticle.validUrl("src", value), false);
		assert.throws(() => GSArticle.parse('<img src="' + value + '">'));
	}
});

test("Lodestone preview reads only the selected page and validates saved snapshots", async t => {
	const {root, put} = fixture(t);
	const {guideHandler} = require("../src/se-guide");
	put("Assets/js/core.js", 'const JOBS = {\n\tPLD: {name: "Paladin", role: "Tank"},\n\tWAR: {name: "Warrior", role: "Tank"},\n};');
	put("DB/Menu/Menu.json", JSON.stringify({MenuDoWDoM: [{name: "Tank", jobs: [{name: "Paladin", link: "PLD"}, {name: "Warrior", link: "WAR"}]}], MenuDoHDoL: []}));
	put("DB/Skills/Tank/Paladin.json", "{}");
	put("Page/PLD.html", '<body data-skill-cards><div class="job-story"></div><button data-mode="pve"></button></body>');
	const handler = guideHandler(root, root, () => assert.fail("Unexpected download"));
	const local = async () => {
		let body;
		await handler({method: "GET", headers: {"x-devtools": "skills"}}, {setHeader() {}, end(text) {body = JSON.parse(text);}}, "/__dev/skills/guide/PLD/local");
		return body;
	};
	assert.equal((await local()).snapshot, null);
	const name = "temp/SquareEnix/PLD.json";
	const skill = {name: "A", skill_icon: "test.png", content: "Hit"};
	const tables = {"PVE Skill": [skill], Trait: [skill]};
	const address = "https://eu.finalfantasyxiv.com/jobguide/paladin/";
	for (const bad of ["{", "null", JSON.stringify({tables: {Trait: []}}), JSON.stringify({tables, url: address.replace("paladin", "warrior")})]) {
		const file = put(name, bad);
		await assert.rejects(local(), {status: 409});
		assert.equal(fs.readFileSync(file, "utf8"), bad);
	}
	put(name, JSON.stringify({tables}));
	assert.equal((await local()).snapshot.url, address);
	put("temp/SkillReviews/PLD.json", "{}");
	await assert.rejects(local(), {status: 409});
});

test("Exclusive writes clean up a new file on failure without touching existing files", t => {
	const {root} = fixture(t);
	const {writeNewFile} = require("../src/backups");
	const dest = path.join(root, "new.html");
	const original = path.join(root, "index.html");
	assert.throws(() => writeNewFile(original, "new"), {code: "EEXIST"});
	assert.equal(fs.readFileSync(original, "utf8"), "page");
	t.mock.method(fs, "fsyncSync", () => { throw Error("test flush error"); });
	assert.throws(() => writeNewFile(dest, "new"), /test flush error/);
	assert.equal(fs.existsSync(dest), false);
});

test("Interrupted multi-file backup does not leave a broken history entry", t => {
	const {root, put} = fixture(t);
	put("Page/PLD.html", "page two");
	const backups = createBackups(root, root);
	const original = backups.snapshot(["index.html"], "manual");
	const store = path.join(root, "temp/backups");
	const folder = path.join(store, fs.readdirSync(store)[0]);
	const sync = fs.fsyncSync;
	let writes = 0;
	t.mock.method(fs, "fsyncSync", fd => {
		if (++writes === 2) throw Error("test backup error");
		return sync(fd);
	});
	assert.throws(() => backups.snapshot(["index.html", "Page/PLD.html"], "manual"), /test backup error/);
	assert.deepEqual(fs.readdirSync(folder), [original.id]);
	assert.equal(fs.readFileSync(path.join(root, "Page/PLD.html"), "utf8"), "page two");
});

test("Combo validation only accepts declared template properties", () => {
	const {validateCombo} = require("../public/ComboEditor/validation");
	const combo = {title: "Combo", description: "", sequenceLabel: "", effectLabel: "",
		combos: [{layout: "row", steps: [{skill: "PVE Skill 01"}]}]};
	assert.doesNotThrow(() => validateCombo(combo, combo));
	for (const name of ["constructor", "toString", "extra"]) {
		const next = structuredClone(combo);
		next.combos[0][name] = "unexpected";
		assert.throws(() => validateCombo(next, combo), /схема/);
	}
});
