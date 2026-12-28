"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {createServer} = require("./server");
const {validateCombo} = require("./public/ComboEditor/validation");

test("Local DEVTools, site and isolated writes", async t => {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	const init = (name, data) => {
		const file = path.join(website, name);
		fs.mkdirSync(path.dirname(file), {recursive: true});
		fs.writeFileSync(file, data);
		return file;
	};
	const combo = {title: "Test", description: "", sequenceLabel: "", effectLabel: "", combos: [{steps: [{skill: "PVE Skill 01"}]}]};
	const file = init("DB/Combo/Test.json", JSON.stringify(combo));
	init("Assets/js/config.js", "const CONFIG={SITE:{}};");
	init("Page/PLD.html", "PLD");
	init("index.html", "home");
	init("data/GlobalSearch.json", "[]");
	const server = createServer({website, cdn: website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = url => fetch(origin + url);
	const home = await (await get("/")).text();
	assert.match(home, /data-tool="home"/);
	const tools = ["SkillEditor", "ComboEditor", "SkillViewer", "Backups", "JobManager"];
	for (const name of tools) {
		const html = await (await get("/" + name)).text();
		assert.match(html, /Shared\/job-picker\.js/);
		assert.match(html, /Shared\/job-picker\.css/);
		assert.doesNotMatch(html, /<select\b[^>]*\bid="(?:profession|page|job)"/);
		assert.match(html, /Shared\/professions\.js/);
		assert.match(html, /Shared\/professions\.css/);
	}
	assert.match(home, /Shared\/professions\.js/);
	assert.match(home, /Shared\/professions\.css/);
	for (const asset of ["Shared/professions.js", "Shared/professions.css", "Shared/job-picker.js", "Shared/job-picker.css", "SkillEditor/job-picker.js"]) {
		assert.equal((await get("/DEVTools/" + asset)).status, 200);
	}
	assert.equal(await (await get("/index")).text(), "home");
	assert.equal(await (await get("/Page/PLD")).text(), "PLD");
	assert.match(await (await get("/Assets/js/config.js")).text(), /\/CDN/);
	assert.equal(await (await get("/CDN/data/GlobalSearch.json")).text(), "[]");
	for (const url of ["/DEVTools/", "/DEVTools/ComboEditor/", "/DEVTools/GSEditor/", "/DEVTools/SkillViewer/"]) {
		const response = await get(url);
		assert.equal(response.status, 200);
		assert.match(await response.text(), /Shared\/navigation.js/);
	}
	for (const url of ["/DEVTools/server.js", "/config.local.json", "/.git/config", "/DEVTools/..%2fserver.js", "/DB/Combo/", "/CDN/Assets/js/config.js"]) {
		assert.equal((await get(url)).status, 404);
	}
	const url = "/DB/Combo/Test.json";
	const tag = (await get(url)).headers.get("etag");
	assert.ok(tag);
	const put = async (value, extra = {}, target = url) => (await fetch(origin + target, {
		method: "PUT", headers: {origin, "X-DevTools": "combo", "Content-Type": "application/json", "If-Match": tag, ...extra},
		body: JSON.stringify(value),
	})).status;
	const next = {...combo, title: "Edited"};
	assert.equal(await put(next, {origin: "https://example.org"}), 403);
	assert.equal(await put(next, {}, "/DB/Skills/Test.json"), 403);
	assert.equal(await put({}), 422);
	assert.equal(await put({...combo, combos: []}), 422);
	assert.deepEqual(JSON.parse(fs.readFileSync(file)), combo);
	assert.equal(await put(next), 204);
	const {entries} = await (await get("/__dev/backups")).json();
	assert.equal(entries.length, 1);
	assert.equal(entries[0].reason, "combo");
	const copy = await (await get("/__dev/backups/preview?id=" + entries[0].id + "&name=DB/Combo/Test.json")).json();
	assert.deepEqual(JSON.parse(copy.saved), combo);
	assert.deepEqual(JSON.parse(copy.current), next);
	assert.equal(await put(combo), 412);
	assert.deepEqual(JSON.parse(fs.readFileSync(file)), next);
});

test("Existing combo templates", () => {
	const {website} = fs.existsSync(path.join(__dirname, "config.local.json")) ? require("./config.local.json") : require("./config.example.json");
	const dir = path.resolve(__dirname, website, "DB/Combo");
	for (const name of fs.readdirSync(dir).filter(name => name.endsWith(".json"))) {
		const original = JSON.parse(fs.readFileSync(path.join(dir, name)));
		validateCombo(original, original);
	}
});

test("Live reload watches site resources and keeps files on disk intact", async t => {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	for (const dir of ["Assets/js", "Assets/css", "Page", "DB/Combo"]) {
		fs.mkdirSync(path.join(website, dir), {recursive: true});
	}
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	const page = path.join(website, "Page/PLD.html");
	fs.writeFileSync(page, "<body>Paladin</body>");
	const server = createServer({website});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const html = await (await fetch(origin + "/Page/PLD")).text();
	assert.match(html, /live-reload\.js/);
	assert.match(html, /data-page="%2FPage%2FPLD.html"/);
	assert.equal(fs.readFileSync(page, "utf8"), "<body>Paladin</body>");
	const since = html.match(/data-since="([^"]+)"/)[1];
	const changes = async cursor => (await fetch(origin + "/__dev/changes?since=" + cursor)).json();
	assert.equal((await changes("old-session")).reset, true);
	assert.deepEqual((await changes(since)).files, []);
	const names = ["Page/PLD.html", "DB/Combo/Paladin.json", "Assets/css/style.min.css", "Assets/js/config.js", "index.html"];
	for (const name of names) fs.writeFileSync(path.join(website, name), "updated");
	for (let i = 0; i < 50; i++) {
		await new Promise(resolve => setTimeout(resolve, 50));
		const result = await changes(since);
		if (result.files.length === names.length) break;
	}
	assert.deepEqual((await changes(since)).files.sort(), names.map(name => "/" + name).sort());
});

test("Open browser uses the local URL without running a browser during tests", t => {
	const cp = require("node:child_process");
	const {EventEmitter} = require("node:events");
	const spawn = t.mock.method(cp, "spawn", () => Object.assign(new EventEmitter(), {unref() {}}));
	const url = "http://127.0.0.1:5500/";
	require("./live-reload").openBrowser(url);
	assert.equal(spawn.mock.callCount(), 1);
	assert.equal(spawn.mock.calls[0].arguments[1].at(-1), url);
});

test("Page history, preview, conflicts, restore and recovery", async t => {
	const base = fs.mkdtempSync(path.join(__dirname, ".test-"));
	t.after(() => fs.rmSync(base, {recursive: true, force: true}));
	const website = path.join(base, "website");
	for (const dir of ["Assets/js", "Page", "DB/Skills/Tank", "DB/HUD"]) {
		fs.mkdirSync(path.join(website, dir), {recursive: true});
	}
	const name = "Page/PLD.html";
	const page = path.join(website, name);
	const original = "\uFEFF<p>Паладин</p>\r\n";
	fs.writeFileSync(page, original);
	fs.writeFileSync(path.join(website, "index.html"), "Home");
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	fs.writeFileSync(path.join(website, "DB/Skills/Tank/Paladin.json"), "{}");
	fs.writeFileSync(path.join(website, "DB/HUD/Paladin.json"), "{}");
	const server = createServer({website, liveReload: false}, base);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const api = origin + "/__dev/backups";
	const history = async () => (await fetch(api)).json();
	const preview = id => fetch(api + "/preview?" + new URLSearchParams({id, name}));
	const post = (body, route = "", extra = {}) => fetch(api + route, {
		method: "POST", headers: {origin, "X-DevTools": "backups", "Content-Type": "application/json", ...extra},
		body: JSON.stringify(body),
	});
	assert.equal((await fetch(origin + "/DEVTools/Backups/")).status, 200);
	assert.equal((await history()).names.length, 4);
	assert.equal((await post({names: [name]}, "", {origin: "https://example.org"})).status, 403);
	for (const path of ["../index.html", "Page/../index.html", "Assets/js/config.js", "DB\\Demo.json", "/index.html"]) {
		assert.equal((await post({names: [path]})).status, 400);
	}
	const names = [name, "DB/Skills/Tank/Paladin.json", "DB/HUD/Paladin.json"];
	const {id} = await (await post({names, note: "Патч"})).json();
	const entry = (await history()).entries[0];
	assert.deepEqual(entry.files.map(f => f.name), names);
	assert.equal(entry.note, "Патч");
	const storage = path.join(base, "temp", "backups");
	const dir = path.join(storage, fs.readdirSync(storage)[0], id);
	assert.equal((await fetch(origin + "/temp/backups/" + id + "/manifest.json")).status, 404);
	assert.equal((await (await preview(id)).json()).identical, true);
	// Удаляем только новую тестовую копию, даже если два JSON в ней одинаковые.
	const other = await (await post({names, note: "Временная копия"})).json();
	const otherDir = path.join(path.dirname(dir), other.id);
	const findOther = async () => (await history()).entries.find(item => item.id === other.id);
	const target = await findOther();
	const deletion = {id: other.id, token: target.deleteToken};
	assert.ok(deletion.token);
	assert.equal((await post(deletion, "/delete", {origin: "https://example.org"})).status, 403);
	assert.equal((await post(deletion, "/delete", {"X-DevTools": "jobs"})).status, 403);
	assert.equal((await post({id: "../" + id, token: deletion.token}, "/delete")).status, 400);
	assert.equal((await post({id, token: deletion.token}, "/delete")).status, 409);
	assert.equal((await post({id: other.id}, "/delete")).status, 409);
	const extra = path.join(otherDir, "unknown.txt");
	fs.writeFileSync(extra, "keep");
	assert.equal((await post(deletion, "/delete")).status, 409);
	assert.equal(fs.readFileSync(extra, "utf8"), "keep");
	fs.unlinkSync(extra);
	assert.equal((await post(deletion, "/delete")).status, 200);
	assert.equal(await findOther(), undefined);
	assert.equal(fs.existsSync(otherDir), false);
	assert.equal((await post(deletion, "/delete")).status, 404);
	assert.equal(fs.readFileSync(page, "utf8"), original);
	assert.equal((await (await preview(id)).json()).saved, original);
	fs.writeFileSync(page, "first edit");
	const before = await (await preview(id)).json();
	assert.equal(before.current, "first edit");
	assert.equal(before.saved, original);
	const restore = async (id, token) => (await post({id, name, token}, "/restore")).status;
	fs.writeFileSync(page, "second edit");
	assert.equal(await restore(id, before.token), 409);
	assert.equal(fs.readFileSync(page, "utf8"), "second edit");
	assert.equal(await restore(id, (await (await preview(id)).json()).token), 200);
	assert.equal(fs.readFileSync(page, "utf8"), original);
	const undo = (await history()).entries.find(entry => entry.reason === "restore");
	assert.equal(await restore(undo.id, (await (await preview(undo.id)).json()).token), 200);
	assert.equal(fs.readFileSync(page, "utf8"), "second edit");
	fs.unlinkSync(page);
	const missing = await (await preview(id)).json();
	assert.equal(missing.current, null);
	assert.equal(await restore(id, missing.token), 200);
	assert.equal(fs.readFileSync(page, "utf8"), original);
	fs.writeFileSync(path.join(dir, entry.files[0].hash), "corrupted");
	assert.equal((await preview(id)).status, 409);
	assert.equal(await restore(id, before.token), 409);
	assert.equal(fs.readFileSync(page, "utf8"), original);
});

const SkillData = require("./public/SkillEditor/model");

test("Skill changes require matching version and create a recoverable snapshot", async t => {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	const url = "/DB/Skills/Tank/Paladin.json";
	const file = path.join(website, url);
	fs.mkdirSync(path.dirname(file), {recursive: true});
	fs.mkdirSync(path.join(website, "Assets/js"), {recursive: true});
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	const row = {name: "Fast Blade", id: 9, skill_icon: "abc.png", level: "1", content: "Урон 220."};
	const original = {"PVE Skill 01": row, Update: "7.5"};
	const format = value => JSON.stringify(value, null, "\t").replaceAll("\n", "\r\n") + "\r\n";
	fs.writeFileSync(file, format(original));
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = path => fetch(origin + path);
	const tag = (await get(url)).headers.get("etag");
	assert.ok(tag);
	assert.match(await (await get("/DEVTools/SkillEditor/")).text(), /CoreDB\.js/);
	const put = (value, extra = {}) => fetch(origin + url, {
		method: "PUT", headers: {origin, "X-DevTools": "skills", "Content-Type": "application/json", "If-Match": tag, ...extra},
		body: JSON.stringify(value),
	});
	const edit = fields => ({...original, "PVE Skill 01": {...row, ...fields}});
	const next = edit({content: "Урон 230.<br>Бонус комбо", eorzeadb: "https://example.org/quest"});
	assert.equal((await put(next, {"X-DevTools": "combo"})).status, 403);
	assert.equal((await put(next, {origin: "https://example.org"})).status, 403);
	for (const invalid of [{}, {...original, Update: "9"}, edit({name: ""}), edit({id: 42}), edit({name: 'a" onmouseover="b'}),
		edit({content: "<script>"}), edit({eorzeadb: "javascript:alert(1)"}), edit({skill_icon: 'a" onerror="b.png'})]) {
		assert.equal((await put(invalid)).status, 422);
	}
	assert.equal(fs.readFileSync(file, "utf8"), format(original));
	const response = await put(next);
	assert.equal(response.status, 204);
	assert.notEqual(response.headers.get("etag"), tag);
	assert.equal((await fetch(origin + url, {method: "HEAD"})).headers.get("etag"), response.headers.get("etag"));
	assert.equal((await put(original)).status, 412);
	assert.equal(fs.readFileSync(file, "utf8"), format(next));
	const {entries} = await (await get("/__dev/backups")).json();
	assert.equal(entries.length, 1);
	assert.equal(entries[0].reason, "skills");
	const copy = await (await get("/__dev/backups/preview?id=" + entries[0].id + "&name=" + url.slice(1))).json();
	assert.equal(copy.saved, format(original));
	assert.equal(copy.current, format(next));
});

test("Shared skill values stay separated by job", () => {
	const original = {Action: {name: {MIN: "A", BTN: "B"}, skill_icon: "test.png"}};
	const next = structuredClone(original);
	next.Action.name.MIN = "C";
	SkillData.validate(next, original);
	assert.equal(SkillData.forJob(next.Action, "BTN").name, "B");
	assert.equal(SkillData.forJob(next.Action, "MIN").name, "C");
	delete next.Action.name.BTN;
	assert.throws(() => SkillData.validate(next, original));
});

test("Removing MP leaves the range intact and does not change crafting costs", () => {
	const row = {name: "Fast Blade", skill_icon: "abc.png", recast: "2.5", cost: "250", range: "3y", radius_img: "R1"};
	const without = SkillData.setMP(row, undefined);
	assert.equal(Object.hasOwn(without, "cost"), false);
	assert.equal(without.range, row.range);
	SkillData.validate({skill: without}, {skill: row});
	const restored = SkillData.setMP(without, "250");
	assert.equal(JSON.stringify(restored), JSON.stringify(row));
	SkillData.validate({skill: restored}, {skill: without});
	assert.throws(() => SkillData.validate({skill: {...row, cost: ""}}, {skill: row}));
	const craft = {name: "Synthesis", skill_icon: "abc.png", cost: "10"};
	assert.throws(() => SkillData.validate({skill: SkillData.setMP(craft)}, {skill: craft}));
});

test("The area picker offers the ten existing radius images", () => {
	const {website} = fs.existsSync(path.join(__dirname, "config.local.json")) ? require("./config.local.json") : require("./config.example.json");
	const dir = path.resolve(__dirname, website, "Assets/images/DoWDoM/Radius");
	assert.equal(SkillData.radii.length, 10);
	for (const name of SkillData.radii) {
		assert.ok(fs.existsSync(path.join(dir, name + ".png")));
		assert.equal(SkillData.check("radius_img", name), "");
	}
	assert.ok(SkillData.check("radius_img", "R11"));
});

const GSArticle = require("./public/GSEditor/article");

test("Gold Saucer edits only the article, checks its version and supports recovery", async t => {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	fs.mkdirSync(path.join(website, "Assets/js"), {recursive: true});
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	fs.mkdirSync(path.join(website, "GoldSaucer"));
	const name = "GoldSaucer/Mini-games.html";
	const file = path.join(website, name);
	const markup = '<div class="gs_group"><h2 id="anchor_001">Заголовок</h2>\r\n<p>Пример</p></div>';
	const src = '\uFEFF<header>Меню</header><div class="gs_wrapper">' + markup + '</div><script src="/site.js"></script>';
	fs.writeFileSync(file, src);
	const server = createServer({website}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = url => fetch(origin + url);
	assert.deepEqual(await (await get("/__dev/gold")).json(), {files: ["Mini-games.html"], ref: null});
	const loaded = await get("/__dev/gold/Mini-games.html");
	assert.equal((await loaded.json()).source, src);
	const tag = loaded.headers.get("etag");
	assert.ok(tag);
	assert.match(await (await get("/GoldSaucer/Mini-games")).text(), /live-reload\.js/);
	assert.equal((await get("/__dev/gold/..%2findex.html")).status, 404);
	const put = (body, extra = {}) => fetch(origin + "/" + name, {
		method: "PUT", headers: {origin, "X-DevTools": "gold", "Content-Type": "application/json", "If-Match": tag, ...extra},
		body: JSON.stringify({body}),
	});
	const change = markup.replace("Пример", "Изменено").replace("\r\n", "\n");
	assert.equal((await put(change, {origin: "https://example.org"})).status, 403);
	assert.equal((await put(change, {"X-DevTools": "skills"})).status, 403);
	for (const bad of ["", "<p>Без якоря</p>", markup + "<script></script>", markup + '<img src="javascript:1">',
		markup + '<p onclick="test()">x</p>', markup + "</div>", markup + markup]) {
		assert.equal((await put(bad)).status, 422);
	}
	assert.equal(fs.readFileSync(file, "utf8"), src);
	const response = await put(change);
	assert.equal(response.status, 204);
	assert.notEqual(response.headers.get("etag"), tag);
	assert.equal((await put(markup)).status, 412);
	const next = src.replace("Пример", "Изменено");
	assert.equal(fs.readFileSync(file, "utf8"), next);
	const {entries, names} = await (await get("/__dev/backups")).json();
	assert.ok(names.includes(name));
	assert.equal(entries.length, 1);
	assert.equal(entries[0].reason, "gold");
	const copy = await (await get("/__dev/backups/preview?id=" + entries[0].id + "&name=" + name)).json();
	assert.equal(copy.saved, src);
	assert.equal(copy.current, next);
	const restored = await fetch(origin + "/__dev/backups/restore", {
		method: "POST", headers: {origin, "X-DevTools": "backups", "Content-Type": "application/json"},
		body: JSON.stringify({id: entries[0].id, name, token: copy.token}),
	});
	assert.equal(restored.status, 200);
	assert.equal(fs.readFileSync(file, "utf8"), src);
});

test("Gold Saucer preserves Mahjong tabs, existing anchors and comments", () => {
	const body = '<!-- Rules --><div class="gs_wrapper_nav active" id="one"><h2 id="anchor_001">A</h2></div>' +
		'<div class="gs_wrapper_nav" id="two"><p id="anchor_001">B</p></div>';
	const src = '<div class="gs_wrapper">' + body + '</div>';
	assert.equal(GSArticle.split(src).body, body);
	assert.equal(GSArticle.replace(src, body), src);
	assert.equal(GSArticle.parse(body).blocks.length, 2);
	assert.throws(() => GSArticle.replace(src, body + '<p id="anchor_001">C</p>'));
});

const manager = require("./jobs");

function jobFixture(t) {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-jobs-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	const options = fs.existsSync(path.join(__dirname, "config.local.json")) ? require("./config.local.json") : require("./config.example.json");
	const site = path.resolve(__dirname, options.website);
	for (const name of ["Assets/js/Core/CoreJob.js", "Assets/js/config.js", "Page", "DB/Menu", "DB/Skills", "DB/Combo", "DB/HUD", "JobGuide.html", "CraftingGatheringGuide.html", "sitemap.xml"]) {
		const file = path.join(website, name);
		fs.mkdirSync(path.dirname(file), {recursive: true});
		fs.cpSync(path.join(site, name), file, {recursive: true});
	}
	return website;
}

test("Job Manager checks existing pages, changes only requested fields, protects paths", t => {
	const root = jobFixture(t);
	const {jobs, version} = manager.catalog(root);
	assert.ok(jobs.length >= 34);
	for (const job of jobs) {
		const input = {create: false, version, job: {...job, description: "<test> &\nпроверка"}};
		const {changes} = manager.plan(root, input);
		assert.deepEqual(changes.map(item => item.name), ["Page/" + job.code + ".html"]);
		assert.match(changes[0].after, /&lt;test&gt; &amp;<br \/>проверка/);
	}
	const paladin = jobs.find(job => job.code === "PLD");
	const plan = values => manager.plan(root, {version, create: false, job: {...paladin, ...values}});
	assert.throws(() => plan({role: "Healer"}));
	assert.throws(() => plan({links: ["javascript:alert(1)", ""]}));
	assert.throws(() => plan({slug: "../Test"}));
	assert.throws(() => plan({pve: false, pvp: false}));
	const hidden = plan({pvp: false, hud: false, combo: false});
	const page = hidden.changes.find(change => change.name === "Page/PLD.html").after;
	assert.match(page, /data-disabled-tab="pvp"/);
	assert.doesNotMatch(page, /data-hud|data-combo/);
	assert.match(page, /db-skill-pvp="PVP Skill 01"/);
	assert.ok(!hidden.changes.some(change => change.name.endsWith(".json")));
	const renamed = plan({label: "Test Paladin"});
	assert.ok(renamed.changes.some(change => change.name === "DB/Menu/Menu.json" && change.after.includes("Test Paladin")));
	assert.ok(renamed.changes.some(change => change.name === "JobGuide.html" && change.after.includes("Test Paladin (PLD)")));
});

test("Job Manager previews a new job, saves once, detects stale plans and backs up the old files", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = url => fetch(origin + url);
	const post = (action, data, extra = {}) => fetch(origin + "/__dev/jobs/" + action, {
		method: "POST", headers: {origin, "X-DevTools": "jobs", "Content-Type": "application/json", ...extra},
		body: JSON.stringify(data),
	});
	const list = async () => (await get("/__dev/jobs")).json();
	const {version, jobs} = await list();
	const job = {label: "Test Job", slug: "TestJob", role: "Tank", code: "XQZ", description: "Новая профессия", links: [""],
		pve: true, pvp: true, pveCount: 3, pvpCount: 2, combo: true, hud: true};
	const input = {create: true, version, job};
	for (const role of new Set(jobs.map(entry => entry.role))) {
		const combat = !["Craft", "Gathering"].includes(role);
		const proposal = manager.plan(website, {...input, job: {...job, role, pvp: combat, combo: combat, hud: combat}});
		assert.ok(proposal.changes.some(change => change.name === "Page/XQZ.html"));
	}
	assert.equal((await post("plan", input, {origin: "https://example.org"})).status, 403);
	assert.equal((await post("plan", {...input, job: {...job, code: "PLD"}})).status, 422);
	const {token, changes} = await (await post("plan", input)).json();
	assert.equal(changes.length, 8);
	assert.equal((await get("/Page/XQZ")).status, 404);
	assert.equal((await post("save", input)).status, 409);
	assert.equal((await post("save", {...input, token, job: {...job, description: "Другой текст"}})).status, 409);
	const guide = path.join(website, "JobGuide.html");
	const original = fs.readFileSync(guide);
	fs.appendFileSync(guide, "\n");
	assert.equal((await post("save", {...input, token})).status, 409);
	fs.writeFileSync(guide, original);
	assert.equal((await post("save", {...input, token})).status, 200);
	assert.equal((await post("save", {...input, token})).status, 409);
	const result = await list();
	assert.equal(result.jobs.length, jobs.length + 1);
	const created = result.jobs.find(item => item.code === "XQZ");
	assert.equal(created.skills, "DB/Skills/Tank/TestJob.json");
	const page = await (await get("/Page/XQZ")).text();
	const skills = await (await get("/" + created.skills)).json();
	assert.equal(Object.keys(skills).length, 5);
	for (const key of Object.keys(skills)) assert.ok(page.includes('="' + key + '"'));
	assert.match(page, /data-hud/);
	assert.match(page, /data-combo/);
	assert.doesNotMatch(page, /Paladin|PLD/);
	const combo = await (await get("/DB/Combo/TestJob.json")).json();
	validateCombo(combo, combo);
	assert.ok(combo.combos[0].steps.every(step => skills[step.skill]));
	const {entries} = await (await get("/__dev/backups")).json();
	assert.equal(entries[0].reason, "jobs");
	assert.equal(entries[0].files.length, 4);
	assert.ok(entries[0].files.some(f => f.name === "Assets/js/Core/CoreJob.js"));
	const update = {create: false, version: result.version, job: {...created, label: "New Label", combo: false, pvp: false}};
	const change = await (await post("plan", update)).json();
	assert.equal((await post("save", {...update, token: change.token})).status, 200);
	const edited = (await list()).jobs.find(item => item.code === "XQZ");
	assert.equal(edited.label, "New Label");
	assert.equal(edited.combo, false);
	assert.equal(edited.pvp, false);
	assert.equal(edited.skills, created.skills);
	assert.equal((await get("/DB/Combo/TestJob.json")).status, 200);
});

test("Job Manager rolls back a partially written set if a guide cannot be replaced", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const {version, jobs} = manager.catalog(website);
	assert.equal(jobs.find(j => j.code === "BLU").pvp, false);
	assert.equal(jobs.find(j => j.code === "BST").tabs, false);
	const job = {label: "Test Job", slug: "TestJob", role: "Tank", code: "XQZ", description: "", links: [""],
		pve: true, pvp: false, pveCount: 2, combo: true, hud: true};
	const input = {create: true, version, job};
	const {changes, token} = manager.plan(website, input);
	const rename = fs.renameSync;
	t.mock.method(fs, "renameSync", (from, to) => {
		if (to === path.join(website, "JobGuide.html")) throw Object.assign(Error("test"), {status: 409});
		return rename(from, to);
	});
	const response = await fetch(origin + "/__dev/jobs/save", {method: "POST",
		headers: {origin, "X-DevTools": "jobs", "Content-Type": "application/json"},
		body: JSON.stringify({...input, token})});
	assert.equal(response.status, 409);
	assert.equal(await response.text(), "test");
	for (const {name, before} of changes) {
		const file = path.join(website, name);
		if (before === null) assert.equal(fs.existsSync(file), false);
		else assert.equal(fs.readFileSync(file, "utf8"), before);
	}
});

test("Short URLs keep editor resources, old bookmarks and site navigation working", async t => {
	const website = fs.mkdtempSync(path.join(__dirname, ".test-routes-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	for (const dir of ["Assets/js", "DB/Menu", "Page", "GoldSaucer"]) fs.mkdirSync(path.join(website, dir), {recursive: true});
	const html = '<a href="/">Home</a><a href="/Page/PLD.html?x=1#pvp">PLD</a><a href="https://example.org/doc.html">Docs</a>';
	const menu = '{"links":[{"link":"/"},{"link":"PLD"}]}';
	for (const [file, text] of Object.entries({
		"Assets/js/config.js": "", "index.html": "site", "JobGuide.html": html, "Page/PLD.html": "Paladin",
		"GoldSaucer/Mini-games.html": "Mini-games", "DB/Menu/Menu.json": menu,
	})) fs.writeFileSync(path.join(website, file), text);
	const server = createServer({website}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = (url, options) => fetch(origin + url, options);
	const pages = ["", "JobManager", "SkillEditor", "ComboEditor", "SkillViewer", "GSEditor", "GSEditor/builder", "Backups"];
	for (const page of pages) {
		const url = "/" + page;
		const response = await get(url, {redirect: "manual"});
		assert.equal(response.status, 200, url);
		assert.equal((await get(url, {method: "HEAD"})).status, 200);
		const text = await response.text();
		const file = !page ? "/DEVTools/DEVPage.html" : "/DEVTools/" + (page.includes("/") ? page + ".html" : page + "/index.html");
		assert.ok(text.includes('data-page="' + encodeURIComponent(file) + '"'), url);
		const base = new URL(text.match(/<base href="([^"]+)"/)[1], response.url);
		for (const [, ref] of text.matchAll(/(?:src|href)="([^"/][^"]*)"/g)) {
			const asset = new URL(ref, base);
			assert.equal((await fetch(asset)).status, 200, asset.href);
		}
	}
	for (const [before, after] of [
		["/DEVTools/DEVPage.html", "/"], ["/DEVTools/", "/"], ["/DEVTools", "/"], ["/DEVTools/DEVPage", "/"],
		["/DEVTools/SkillEditor/index.html?job=PLD", "/SkillEditor?job=PLD"], ["/DEVTools/GSEditor/builder.html", "/GSEditor/builder"],
		["/DEVTools/Backups/", "/Backups"], ["/index.html", "/index"], ["/JobGuide.html", "/JobGuide"],
		["/Page/PLD.html?skill=abc%2Bdef", "/Page/PLD?skill=abc%2Bdef"], ["/GoldSaucer/Mini-games.html", "/GoldSaucer/Mini-games"],
	]) {
		const response = await get(before);
		assert.equal(response.url, origin + after);
		assert.equal(response.status, 200);
	}
	const guide = await (await get("/JobGuide")).text();
	assert.ok(guide.includes('href="/index"'));
	assert.ok(guide.includes('href="/Page/PLD?x=1#pvp"'));
	assert.ok(guide.includes('href="https://example.org/doc.html"'));
	assert.equal((await (await get("/DB/Menu/Menu.json")).json()).links[0].link, "/index");
	assert.equal(fs.readFileSync(path.join(website, "DB/Menu/Menu.json"), "utf8"), menu);
	assert.equal(fs.readFileSync(path.join(website, "JobGuide.html"), "utf8"), html);
	assert.equal((await get("/Page/PLD", {method: "PUT"})).status, 403);
	assert.equal((await get("/GoldSaucer/Mini-games", {method: "PUT"})).status, 403);
});

const SkillOrder = require("./public/SkillEditor/order");
const {prepare: prepareOrder} = require("./skill-order");

test("Numbering follows the skill, keeps service fields, and never crosses groups", () => {
	const row = name => ({name, skill_icon: "abc.png"});
	const db = {"PVE Skill 01": row("A"), "PVE Skill 02": row("B"), "PVE Skill 03": row("C"),
		Update: "7.5", "Trait 01": row("Passive"), "PVP Skill 01": row("PvP")};
	const keys = SkillOrder.keys(db);
	const moved = SkillOrder.move(keys, keys[2], 0);
	const result = SkillOrder.arrange(db, moved.filter(k => k !== keys[0]));
	assert.deepEqual(Object.keys(result.output), ["PVE Skill 01", "PVE Skill 02", "Update", "Trait 01", "PVP Skill 01"]);
	assert.equal(result.output["PVE Skill 01"].name, "C");
	assert.equal(result.output["PVE Skill 02"].name, "B");
	assert.equal(result.output.Update, db.Update);
	assert.equal(result.changes.get("PVE Skill 01"), null);
	assert.throws(() => SkillOrder.arrange(db, []));
	assert.throws(() => SkillOrder.arrange(db, [keys[0], keys[0]]));
	assert.throws(() => SkillOrder.arrange(db, [...keys].reverse()));
	assert.throws(() => SkillOrder.arrange(db, ["Update"]));
	assert.throws(() => SkillOrder.move(keys, keys[0], 3));
});

test("Reordering and deletion update pages and combo references in one checked save", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const skills = "DB/Skills/Tank/Paladin.json", combo = "DB/Combo/Paladin.json", page = "Page/PLD.html";
	const read = file => fs.readFileSync(path.join(website, file), "utf8");
	const db = await fetch(origin + "/" + skills);
	const tag = db.headers.get("etag"), data = await db.json();
	const before = [skills, combo, page].map(read);
	const first = "PVE Skill 01", second = "PVE Skill 02", third = "PVE Skill 03";
	const keys = SkillOrder.keys(data);
	const order = SkillOrder.move(keys, third, 0).filter(k => k !== first);
	const input = {code: "PLD", data: structuredClone(data), order};
	input.data[third].content = "Новый текст";
	const post = (stage, extras = {}, headers = {}) => fetch(origin + "/__dev/skills/" + stage, {
		method: "POST", headers: {origin, "X-DevTools": "skills", "Content-Type": "application/json", "If-Match": tag, ...headers},
		body: JSON.stringify({...input, ...extras}),
	});
	assert.equal((await post("plan", {}, {origin: "https://example.org"})).status, 403);
	assert.equal((await post("plan", {}, {"If-Match": "old"})).status, 412);
	assert.equal((await post("plan", {order: [first, first]})).status, 422);
	const forged = structuredClone(data);
	forged[third].id = -1;
	assert.equal((await post("plan", {data: forged})).status, 422);
	const {token, missing, files} = await (await post("plan")).json();
	assert.deepEqual(missing, [first]);
	assert.deepEqual(files.sort(), [skills, page, combo].sort());
	assert.equal((await post("save", {token})).status, 422);
	assert.equal((await post("save", {token, replacements: {[first]: "Trait 01"}})).status, 422);
	const patch = {token, replacements: {[first]: second}};
	fs.appendFileSync(path.join(website, combo), "\n");
	assert.equal((await post("save", patch)).status, 409);
	fs.writeFileSync(path.join(website, combo), before[1]);
	assert.deepEqual([skills, combo, page].map(read), before);
	const saved = await post("save", patch);
	assert.equal(saved.status, 200);
	assert.equal(saved.headers.get("etag"), (await fetch(origin + "/" + skills)).headers.get("etag"));
	assert.equal((await post("save", patch)).status, 412);
	const next = JSON.parse(read(skills));
	assert.equal(next[first].id, data[third].id);
	assert.equal(next[first].name, data[third].name);
	assert.equal(next[first].content, "Новый текст");
	assert.deepEqual(next[second], data[second]);
	assert.deepEqual(next["PVP Skill 01"], data["PVP Skill 01"]);
	const steps = JSON.parse(read(combo)).combos[0].steps;
	assert.equal(steps[0].skill, second);
	assert.equal(steps[1].skill, first);
	assert.equal(steps[2].previous, "PVE Skill 08");
	const rows = [...read(page).matchAll(/id="pve_action_(\d+)" db-skill="(PVE Skill \d+)"/g)];
	assert.deepEqual(rows.map(m => m[2]), Object.keys(next).filter(k => k.startsWith("PVE Skill ")));
	assert.ok(rows.every(m => m[2] === "PVE Skill " + m[1]));
	const {entries} = await (await fetch(origin + "/__dev/backups")).json();
	assert.equal(entries.length, 1);
	assert.deepEqual(entries[0].files.map(f => f.name).sort(), files);
});

test("Alternate combo keys and shared crafting pages follow the new order", t => {
	const root = jobFixture(t);
	function prepare(code, operation) {
		const job = manager.catalog(root).jobs.find(j => j.code === code);
		const source = fs.readFileSync(path.join(root, job.skills), "utf8");
		const data = JSON.parse(source);
		const tag = '"' + require("node:crypto").createHash("sha256").update(source).digest("hex") + '"';
		return prepareOrder(root, {code, data, order: operation(SkillOrder.keys(data))}, tag);
	}
	const rdm = prepare("RDM", keys => SkillOrder.move(keys, "PVE Skill 37", 0));
	assert.match(rdm.files.find(f => f.name.endsWith("Combo/RedMage.json")).after, /"alternate":\s*"PVE Skill 01"/);
	const craft = prepare("CRP", keys => keys.filter(k => k !== "Action 01"));
	assert.equal(craft.files.filter(f => f.name.startsWith("Page/")).length, 8);
	for (const f of craft.files.slice(1)) assert.equal(f.after.split("db-skill-craft=").length, f.before.split("db-skill-craft=").length - 1);
	const blu = prepare("BLU", keys => SkillOrder.move(keys, "Action 101", 0));
	assert.equal(JSON.parse(blu.files[0].after)["Action 01"].name, JSON.parse(blu.files[0].before)["Action 101"].name);
});

test("Insert a new PvE skill with a backup, HTML slot and updated combo references", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const skills = "DB/Skills/Tank/Paladin.json", combo = "DB/Combo/Paladin.json", page = "Page/PLD.html";
	const read = file => fs.readFileSync(path.join(website, file), "utf8");
	const db = await fetch(origin + "/" + skills);
	const original = await db.json(), template = "PVE Skill 01", key = "PVE Skill 1000001";
	const row = SkillOrder.newRow(original[template], {code: "PLD", name: "Test", content: "Строка 1<br>Строка 2"});
	const data = SkillOrder.insert(original, template, key, row);
	const order = SkillOrder.move(SkillOrder.keys(data), key, 0);
	const post = (stage, extras = {}) => fetch(origin + "/__dev/skills/" + stage, {
		method: "POST", headers: {origin, "X-DevTools": "skills", "Content-Type": "application/json", "If-Match": db.headers.get("etag")},
		body: JSON.stringify({code: "PLD", data, order, additions: {[key]: template}, ...extras}),
	});
	assert.equal((await post("plan", {additions: {[key]: "Trait 01"}})).status, 422);
	for (const bad of [{id: 42}, {content: ""}, {name: "<x>"}, {skill_icon: "invalid"}]) {
		assert.equal((await post("plan", {data: {...data, [key]: {...row, ...bad}}})).status, 422);
	}
	const {token, files, missing} = await (await post("plan")).json();
	assert.deepEqual(missing, []);
	assert.deepEqual(files.sort(), [skills, page, combo].sort());
	assert.deepEqual(JSON.parse(read(skills)), original);
	assert.equal((await post("save", {token})).status, 200);
	for (const name of files) assert.ok(!read(name).includes(key));
	const saved = JSON.parse(read(skills));
	assert.deepEqual(saved[template], row);
	assert.deepEqual(saved["PVE Skill 02"], original[template]);
	assert.deepEqual(saved["PVP Skill 01"], original["PVP Skill 01"]);
	const steps = JSON.parse(read(combo)).combos[0].steps;
	assert.equal(steps[0].skill, "PVE Skill 02");
	assert.equal(steps[2].previous, "PVE Skill 10");
	const rows = [...read(page).matchAll(/id="pve_action_(\d+)" db-skill="(PVE Skill \d+)"/g)];
	assert.deepEqual(rows.map(m => m[2]), Object.keys(saved).filter(k => k.startsWith("PVE Skill ")));
	assert.ok(rows.every(m => m[2] === "PVE Skill " + m[1]));
	const {entries} = await (await fetch(origin + "/__dev/backups")).json();
	assert.equal(entries.length, 1);
	assert.deepEqual(entries[0].files.map(f => f.name).sort(), files);
});

test("Templates keep the section schema without duplicating IDs or unlock quests", () => {
	const template = {id: 13, name: "Old", skill_icon: "old.png", level: "13", content: "Old", eorzeadb: "https://example.org", classification: "Боевой навык<"};
	const row = SkillOrder.newRow(template, {copy: true, name: "New", content: "Effect"});
	assert.deepEqual(row, {name: "New", skill_icon: "old.png", level: "13", content: "Effect", classification: "Боевой навык"});
	const fresh = SkillOrder.newRow(template);
	assert.equal(fresh.level, "1");
	assert.notEqual(fresh.skill_icon, template.skill_icon);
	assert.ok(!("cost" in fresh));
	assert.equal(template.id, 13);
	const shared = SkillOrder.newRow({name: {MIN: "A", BTN: "B"}, skill_icon: {MIN: "a.png", BTN: "b.png"},
		eorzeadb: {MIN: "https://example.org", BTN: ""}}, {name: "Shared"});
	assert.deepEqual(shared.name, {MIN: "Shared", BTN: "Shared"});
	assert.deepEqual(shared.eorzeadb, {MIN: "", BTN: ""});
});

test("Two additions to a shared craft table create distinct rows for each profession", t => {
	const root = jobFixture(t);
	const job = manager.catalog(root).jobs.find(j => j.code === "CRP");
	const source = fs.readFileSync(path.join(root, job.skills), "utf8");
	const tag = '"' + require("node:crypto").createHash("sha256").update(source).digest("hex") + '"';
	let data = JSON.parse(source);
	const additions = {"Action 1000001": "Action 01", "Action 1000002": "Action 02"};
	for (const [key, template] of Object.entries(additions)) {
		data = SkillOrder.insert(data, template, key, SkillOrder.newRow(data[template], {name: "New", content: "Effect"}));
	}
	const order = SkillOrder.move(SkillOrder.keys(data), "Action 1000002", 0);
	const {files} = prepareOrder(root, {code: job.code, data, additions, order}, tag);
	assert.equal(files.length, 9);
	for (const file of files.slice(1)) {
		const rows = [...file.after.matchAll(/id="([^"]+)" db-skill-craft="(Action \d+)"/g)];
		assert.ok(rows.length > 2);
		assert.equal(rows.length, new Set(rows.map(m => m[1])).size);
		assert.equal(file.after.split("db-skill-craft=").length, file.before.split("db-skill-craft=").length + 2);
	}
});

test("Role panel follows actual page order and saves only the shared skill with a backup", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const rolePath = "DB/Skills/RoleActions.json";
	const read = name => fs.readFileSync(path.join(website, name), "utf8");
	const pld = read("DB/Skills/Tank/Paladin.json");
	const page = read("Page/PLD.html");
	const response = await fetch(origin + "/__dev/skills/roles");
	assert.equal(response.status, 200);
	const pages = await response.json();
	assert.deepEqual(pages.PLD.filter(k => k.startsWith("Role Action ")),
		["01", "02", "03", "04", "05", "06", "07"].map(n => "Role Action " + n));
	assert.deepEqual(pages.BRD.slice(0, 2), ["Role Action 19", "Role Action 14"]);
	assert.ok(pages.WHM.includes("RT Healer"));
	assert.ok(pages.PLD.includes("PVP Role Action 01"));
	assert.ok(pages.PLD.includes("PVP Actions 01"));
	assert.deepEqual(pages.CRP, []);
	const used = key => Object.keys(pages).filter(code => pages[code].includes(key));
	assert.deepEqual(used("Role Action 01").sort(), ["DRK", "GNB", "PLD", "WAR"]);
	assert.ok(used("Role Action 06").includes("MNK"));
	assert.ok(used("Role Action 06").includes("BRD"));
	const db = await fetch(origin + "/" + rolePath);
	const data = await db.json(), tag = db.headers.get("etag");
	for (const keys of Object.values(pages)) {
		assert.equal(keys.length, new Set(keys).size);
		for (const k of keys) assert.ok(SkillData.isSkill(data[k]), k);
	}
	const row = data["Role Action 06"];
	row.content = "Новое описание<br>Вторая строка";
	const put = () => fetch(origin + "/" + rolePath, {
		method: "PUT", headers: {origin, "X-DevTools": "skills", "If-Match": tag, "Content-Type": "application/json"},
		body: JSON.stringify(data),
	});
	assert.equal((await put()).status, 204);
	assert.equal((await put()).status, 412);
	assert.deepEqual(JSON.parse(read(rolePath)), data);
	assert.equal(read("DB/Skills/Tank/Paladin.json"), pld);
	assert.equal(read("Page/PLD.html"), page);
	const {entries} = await (await fetch(origin + "/__dev/backups")).json();
	assert.deepEqual(entries[0].files.map(file => file.name), [rolePath]);
});
