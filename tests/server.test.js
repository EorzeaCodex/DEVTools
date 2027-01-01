"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const projectRoot = path.resolve(__dirname, "..");
const {createServer} = require("../server");
const {validateCombo} = require("../public/ComboEditor/validation");

test("Local DEVTools, site and isolated writes", async t => {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-"));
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
	init("Assets/js/core.js", 'const JOBS = {\n\tPLD: {name: "Test", role: "Tank", combo: true},\n};');
	init("DB/Menu/Menu.json", JSON.stringify({MenuDoWDoM: [{name: "Tank", jobs: [{name: "Test", link: "PLD"}]}], MenuDoHDoL: []}));
	const skills = init("DB/Skills/Tank/Test.json", JSON.stringify({"PVE Skill 01": {name: "First", skill_icon: "first.png"}}));
	const page = '<body data-skill-cards><div class="job-story">PLD</div></body>';
	const jobFile = init("Page/PLD.html", page);
	init("Redesign/PLD.html", '<body><a href="/Redesign/PLD.html">Paladin</a></body>');
	init("Redesign/js/PLDCards.js", "export {};");
	init("Redesign/css/PLDCards.css", ".skills {}");
	init("Redesign/Screenshots/PLD-Preview.png", "image");
	init("Redesign/private.json", "{}");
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
	for (const asset of ["Shared/professions.js", "Shared/professions.css", "Shared/job-picker.js", "Shared/job-picker.css", "SkillEditor/guide-preview.js"]) {
		assert.equal((await get("/DEVTools/" + asset)).status, 200);
	}
	assert.equal(await (await get("/index")).text(), "home");
	assert.doesNotMatch(home, /Shared\/debug\.js/);
	const job = await (await get("/Page/PLD?skill=abc")).text();
	assert.match(job, /<script defer src="\/DEVTools\/Shared\/debug\.js" data-live="false"><\/script>/);
	assert.equal((await get("/DEVTools/Shared/debug.css")).status, 200);
	assert.equal((await get("/DEVTools/Shared/debug.js")).status, 200);
	assert.equal(fs.readFileSync(jobFile, "utf8"), page);
	const preview = await get("/Redesign/PLDCards.html?demo=1");
	assert.equal(preview.status, 200);
	assert.equal(preview.url, origin + "/Redesign/PLD?demo=1");
	assert.equal((await get("/Redesign/PLD.html")).url, origin + "/Redesign/PLD");
	const markup = await preview.text();
	assert.match(markup, /Shared\/debug\.js/);
	assert.ok(markup.includes('href="/Redesign/PLD"'));
	for (const [asset, type] of [
		["js/PLDCards.js", "text/javascript"], ["css/PLDCards.css", "text/css"], ["Screenshots/PLD-Preview.png", "image/png"],
	]) {
		const response = await get("/Redesign/" + asset);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get("content-type").split(";")[0], type);
	}
	assert.equal((await get("/Redesign/private.json")).status, 404);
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
	const skillTag = (await get("/DB/Skills/Tank/Test.json")).headers.get("etag");
	const put = async (value, extra = {}, target = url) => (await fetch(origin + target, {
		method: "PUT", headers: {origin, "X-DevTools": "combo", "Content-Type": "application/json", "If-Match": tag, "X-Skills-Version": skillTag, ...extra},
		body: JSON.stringify(value),
	})).status;
	const next = {...combo, title: "Edited"};
	assert.equal(await put(next, {origin: "https://example.org"}), 403);
	assert.equal(await put(next, {}, "/DB/Skills/Test.json"), 403);
	assert.equal(await put(next, {}, "/Redesign/PLDCards.html"), 403);
	assert.equal(await put({}), 422);
	assert.equal(await put({...combo, combos: []}), 422);
	const self = {skill: "PVE Skill 01", alternate: "PVE Skill 01"};
	assert.equal(await put({...combo, combos: [{steps: [self]}]}), 422);
	assert.equal(await put({...combo, combos: [{steps: [{skill: "PVE Skill 99"}]}]}), 422);
	const initial = fs.readFileSync(skills, "utf8");
	fs.writeFileSync(skills, initial.replace("First", "Second"));
	assert.equal(await put(next), 412);
	fs.writeFileSync(skills, initial);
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

test("CDN discovery prefers JobUpdates and keeps copied icons public", async t => {
	const base = fs.mkdtempSync(path.join(projectRoot, ".test-cdn-"));
	t.after(() => fs.rmSync(base, {recursive: true, force: true}));
	const website = path.join(base, "site");
	const config = path.join(website, "Assets/js/config.js");
	fs.mkdirSync(path.dirname(config), {recursive: true});
	const source = [
		'const CONFIG = {SITE: {CDN: "https://cdn.example/"}};',
		'function getIconUrl(icon) { return /^(https?:|\\/)/.test(icon) ? icon : CONFIG.SITE.CDN.replace(/\\/$/, "") + "/data/icons/" + icon; }',
	].join("\n");
	fs.writeFileSync(config, source);
	const start = cdn => createServer({website, cdn, liveReload: false}, base);
	assert.equal(start().cdn, null);
	const current = path.join(base, "JobUpdates"), old = path.join(base, "FFXIVJobUpdatesRU");
	for (const root of [current, old]) {
		fs.mkdirSync(path.join(root, "data/icons"), {recursive: true});
		fs.writeFileSync(path.join(root, "data/GlobalSearch.json"), "[]");
	}
	fs.writeFileSync(path.join(old, "data/UpdateFlags.json"), "{}");
	assert.equal(start().cdn, old);
	fs.writeFileSync(path.join(current, "data/UpdateFlags.json"), "{}");
	fs.writeFileSync(path.join(current, "data/icons/test.png"), "local icon");
	assert.equal(start("auto").cdn, current);
	assert.equal(start(old).cdn, old);
	assert.equal(start(null).cdn, null);

	const server = start();
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const get = url => fetch(origin + url);
	const runtime = await (await get("/Assets/js/config.js")).text();
	const helpers = await (await get("/DEVTools/Shared/professions.js")).text();
	const context = {};
	require("node:vm").runInNewContext(runtime + "\n" + helpers, context);
	const url = context.getIconUrl("test.png");
	assert.equal(url, "/CDN/data/icons/test.png");
	assert.equal(await (await get(url)).text(), "local icon");
	assert.equal(await (await get("/CDN/data/GlobalSearch.json")).text(), "[]");
	assert.equal(await (await get("/CDN/data/UpdateFlags.json")).text(), "{}");
	assert.equal(context.publicIconUrl("test.png"), "https://cdn.example/data/icons/test.png");
	assert.equal(context.publicIconUrl("/Assets/images/a.png"), "/Assets/images/a.png");
	assert.equal(context.publicIconUrl("https://example.org/a.png"), "https://example.org/a.png");
	assert.equal((await fetch(origin + url, {method: "PUT", body: "edited"})).status, 403);
	assert.equal(fs.readFileSync(config, "utf8"), source);
});

test("Existing combo templates", () => {
	const {website} = fs.existsSync(path.join(projectRoot, "config.local.json")) ? require("../config.local.json") : require("../config.example.json");
	const dir = path.resolve(projectRoot, website, "DB/Combo");
	for (const name of fs.readdirSync(dir).filter(name => name.endsWith(".json"))) {
		const original = JSON.parse(fs.readFileSync(path.join(dir, name)));
		validateCombo(original, original);
	}
});

test("Preview dock keeps local settings, inspects JSON and links to the selected skill", async () => {
	const source = fs.readFileSync(path.join(projectRoot, "public/Shared/debug.js"), "utf8");
	const storage = new Map(), pages = [];
	const localStorage = {
		getItem: key => storage.get(key) ?? null,
		setItem(key, value) {
			storage.set(key, value);
			for (const page of pages) page.dispatchEvent(Object.assign(new Event("storage"), {key}));
		},
	};
	function preview(rows) {
		const window = new EventTarget(), document = new EventTarget(), elements = new Map();
		let opened, file;
		class Node {
			constructor() { this.attrs = new Set(); this.style = {}; this.writes = 0; }
			setAttribute(name, value) { this[name] = value; this.writes++; }
			hasAttribute(name) { return this.attrs.has(name); }
			toggleAttribute(name, on) { if (on) this.attrs.add(name); else this.attrs.delete(name); }
			querySelector(id) {
				if (!elements.has(id)) elements.set(id, new Node());
				return elements.get(id);
			}
		}
		const modes = ["normal", "json", "edit"].map(mode => ({dataset: {mode}, setAttribute() {}}));
		const node = new Node(), $ = name => node.querySelector(name);
		node.attachShadow = () => ({getElementById: $, querySelectorAll: () => modes});
		document.querySelector = () => null;
		document.querySelectorAll = selector => selector === "[data-skill-cards] article" ? rows : [];
		document.currentScript = {dataset: {live: "true"}};
		document.body = {append(host) {
			assert.equal(host.style.display, "none");
			assert.equal(typeof $("dock-style").onload, "function");
		}};
		$("panel").hidden = true;
		document.createElement = () => node;
		window.open = url => opened = url;
		const JOB = {code: "PLD", files: {skills: "/skills", roleActions: "/roles"}};
		const fetch = async url => {
			file = url;
			return {ok: true, json: async () => ({"PVE Skill 01": {name: "Fast Blade"}})};
		};
		require("node:vm").runInNewContext(source, {window, document, localStorage, JOB, fetch, URLSearchParams, Event});
		pages.push(window);
		return {node, $, modes, async click(row) {
			document.closest = selector => selector === "[data-skill-cards] article" ? row : null;
			document.dispatchEvent(Object.assign(new Event("click"), {button: 0}));
			await new Promise(resolve => setImmediate(resolve));
			return {opened, file};
		}};
	}
	const row = (name, value, title = "") => ({
		title, attributes: [{name, value}], removeAttribute(name) { if (name === "title") this.title = ""; },
	});
	const skills = [row("db-skill", "PVE Skill 01"), row("db-skill-pvp", "PVP Skill LB 01"),
		row("db-role-action", "Shared", "Original"), row("class", "other")];
	const {node, $, modes, click} = preview(skills);
	$("dock-style").onload();
	assert.equal(node.style.display, "");
	const writes = $("toggle").writes;
	await click(null);
	await click(null);
	assert.equal($("toggle").writes, writes);
	$("toggle").onclick();
	assert.ok(node.hasAttribute("data-open"));
	await click(null);
	assert.ok(!node.hasAttribute("data-open"));
	const titles = () => skills.map(item => item.title);
	assert.deepEqual(titles(), ["", "", "Original", ""]);
	$("keys").checked = true;
	$("keys").onchange();
	assert.deepEqual(titles(), ["PVE Skill 01", "PVP Skill LB 01", "Original", ""]);
	const limited = row("db-skill-limited", "Action 01");
	preview([limited]);
	assert.equal(limited.title, "Action 01");
	$("keys").checked = false;
	$("keys").onchange();
	assert.deepEqual(titles(), ["", "", "Original", ""]);
	assert.equal(limited.title, "");
	$("reload").checked = false;
	$("reload").onchange();
	assert.ok(node.hasAttribute("data-paused"));
	modes[1].onclick();
	assert.equal((await click(skills[0])).file, "/skills");
	assert.match($("pre").textContent, /Fast Blade/);
	assert.equal((await click(skills[2])).file, "/roles");
	modes[2].onclick();
	assert.equal((await click(skills[1])).opened, "/SkillEditor?job=PLD&skill=PVP+Skill+LB+01");
});

test("The preview switch disconnects live reload and resumes from its last cursor", async () => {
	const window = new EventTarget(), document = new EventTarget(), streams = [];
	let paused = true;
	document.currentScript = {dataset: {page: "/Page/PLD.html", since: "a"}};
	document.scripts = [];
	document.getElementById = id => id === "devtools-dock" ? {hasAttribute: () => paused} : null;
	document.querySelectorAll = () => [];
	require("node:vm").runInNewContext(fs.readFileSync(path.join(projectRoot, "public/Shared/live-reload.js"), "utf8"), {
		window, document, URL, Event, console,
		EventSource: class {
			constructor(url) { this.url = url; streams.push(this); }
			close() { this.closed = true; }
		},
		PerformanceObserver: class { observe() {} },
	});
	function toggle() {
		paused = !paused;
		window.dispatchEvent(new Event("devtools:preview-reload"));
	}
	assert.equal(streams.length, 0);
	toggle();
	assert.equal(streams.length, 1);
	streams[0].onmessage({data: JSON.stringify({cursor: "b", files: []})});
	await new Promise(resolve => setImmediate(resolve));
	toggle();
	assert.ok(streams[0].closed);
	document.dispatchEvent(new Event("visibilitychange"));
	assert.equal(streams.length, 1);
	toggle();
	assert.equal(streams[1].url, "/__dev/changes?since=b");
});

test("Live reload watches site resources and keeps files on disk intact", async t => {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	for (const dir of ["Assets/js", "Assets/css", "Page", "DB/Combo", "Redesign/css"]) {
		fs.mkdirSync(path.join(website, dir), {recursive: true});
	}
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	const page = path.join(website, "Page/PLD.html");
	fs.writeFileSync(page, "<body>Paladin</body>");
	const names = ["Page/PLD.html", "DB/Combo/Paladin.json", "Assets/css/style.min.css", "Assets/js/config.js", "index.html", "Redesign/PLDCards.html", "Redesign/css/PLDCards.css"];
	for (const name of names.slice(1)) fs.writeFileSync(path.join(website, name), "before");
	let fileEvent;
	const watch = fs.watch;
	t.mock.method(fs, "watch", (root, options, callback) => {
		if (root === path.dirname(page)) fileEvent = callback;
		return watch(root, options, callback);
	});
	const server = createServer({website, cdn: null});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const html = await (await fetch(origin + "/Page/PLD")).text();
	assert.match(html, /live-reload\.js/);
	assert.match(html, /Shared\/debug\.js/);
	assert.match(html, /data-page="%2FPage%2FPLD.html"/);
	assert.equal(fs.readFileSync(page, "utf8"), "<body>Paladin</body>");
	for (const route of ["/DB/Combo/Paladin.json", "/Assets/css/style.min.css", "/Assets/js/config.js", "/index", "/Redesign/PLDCards", "/Redesign/css/PLDCards.css"]) {
		assert.match(await (await fetch(origin + route)).text(), /^before/);
	}
	const since = html.match(/data-since="([^"]+)"/)[1];
	const changes = async cursor => (await fetch(origin + "/__dev/changes?since=" + cursor)).json();
	assert.equal((await changes("old-session")).reset, true);
	assert.deepEqual((await changes(since)).files, []);
	// Сигналы от наблюдателя без изменения файла не должны двигать курсор.
	fs.writeFileSync(page, "<body>Paladin</body>");
	fs.writeFileSync(path.join(website, "Page/WAR.html"), "not loaded");
	for (let n = 0; n < 300; n++) fileEvent("change", "PLD.html");
	await new Promise(resolve => setTimeout(resolve, 250));
	assert.deepEqual(await changes(since), {cursor: since, reset: false, files: []});
	for (const name of names) fs.writeFileSync(path.join(website, name), "updated");
	for (let i = 0; i < 50; i++) {
		await new Promise(resolve => setTimeout(resolve, 50));
		const result = await changes(since);
		if (result.files.length === names.length) break;
	}
	assert.deepEqual((await changes(since)).files.sort(), names.map(name => "/" + name).sort());
});

test("A saved JSON sends one SSE update, reading and saving identical JSON sends none", async t => {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	fs.mkdirSync(path.join(website, "Assets/js"), {recursive: true});
	fs.mkdirSync(path.join(website, "data"));
	fs.writeFileSync(path.join(website, "Assets/js/config.js"), "");
	fs.writeFileSync(path.join(website, "index.html"), "<body>Guide</body>");
	const file = path.join(website, "data/GlobalSearch.json");
	fs.writeFileSync(file, "[1]");
	const server = createServer({website, cdn: website}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => { server.close(); server.closeAllConnections(); });
	const origin = "http://127.0.0.1:" + server.address().port;
	const html = await (await fetch(origin + "/index")).text();
	const since = html.match(/data-since="([^"]+)"/)[1];
	const url = origin + "/__dev/changes?since=" + since;
	const response = await fetch(url, {headers: {Accept: "text/event-stream"}, signal: AbortSignal.timeout(4000)});
	const reader = response.body.getReader();
	try {
		const fileUrl = "/CDN/data/GlobalSearch.json";
		assert.equal(await (await fetch(origin + fileUrl + "?v=1")).text(), "[1]");
		fs.writeFileSync(file, "[2]");
		fs.writeFileSync(file, "[3]");
		let received = "";
		while (!received.includes("data: ")) received += Buffer.from((await reader.read()).value).toString();
		const data = JSON.parse(received.match(/data: (.*)/)[1]);
		assert.deepEqual(data.files, [fileUrl]);
		assert.equal(data.reset, false);
		assert.equal(await (await fetch(origin + fileUrl + "?v=2")).text(), "[3]");
		fs.writeFileSync(file, "[3]");
		await new Promise(resolve => setTimeout(resolve, 300));
		assert.deepEqual(await (await fetch(url)).json(), data);
	} finally {
		await reader.cancel();
	}
});

test("Open browser uses the local URL without running a browser during tests", t => {
	const cp = require("node:child_process");
	const {EventEmitter} = require("node:events");
	const spawn = t.mock.method(cp, "spawn", () => Object.assign(new EventEmitter(), {unref() {}}));
	const url = "http://127.0.0.1:5500/";
	require("../src/live-reload").openBrowser(url);
	assert.equal(spawn.mock.callCount(), 1);
	assert.equal(spawn.mock.calls[0].arguments[1].at(-1), url);
});

test("Page history, preview, conflicts, restore and recovery", async t => {
	const base = fs.mkdtempSync(path.join(projectRoot, ".test-"));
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
	for (const bad of ["{", JSON.stringify({...entry, files: [null]})]) {
		fs.writeFileSync(path.join(dir, "manifest.json"), bad);
		const list = await history();
		assert.ok(list.damaged.includes(id));
		assert.ok(list.entries.some(item => item.id === undo.id));
		assert.equal((await preview(id)).status, 409);
	}
});

const SkillData = require("../public/SkillEditor/model");

test("Skill changes require matching version and create a recoverable snapshot", async t => {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-"));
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
	assert.match(await (await get("/DEVTools/SkillEditor/")).text(), /core\.js\?devtools/);
	const put = (value, extra = {}) => fetch(origin + url, {
		method: "PUT", headers: {origin, "X-DevTools": "skills", "Content-Type": "application/json", "If-Match": tag, ...extra},
		body: JSON.stringify(value),
	});
	const edit = fields => ({...original, "PVE Skill 01": {...row, ...fields}});
	const next = edit({content: "Урон 230.<br>Бонус комбо", eorzeadb: "https://eu.finalfantasyxiv.com/lodestone/playguide/db/quest/1/"});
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
	const {website} = fs.existsSync(path.join(projectRoot, "config.local.json")) ? require("../config.local.json") : require("../config.example.json");
	const dir = path.resolve(projectRoot, website, "Assets/images/DoWDoM/Radius");
	assert.equal(SkillData.radii.length, 10);
	for (const name of SkillData.radii) {
		assert.ok(fs.existsSync(path.join(dir, name + ".png")));
		assert.equal(SkillData.check("radius_img", name), "");
	}
	assert.ok(SkillData.check("radius_img", "R11"));
});

const GSArticle = require("../public/GSEditor/article");

test("Gold Saucer edits only the article, checks its version and supports recovery", async t => {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-"));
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
	const comment = '<!-- <div class="gs_wrapper">old</div> -->';
	assert.equal(GSArticle.split(comment + src).body, body);
	assert.equal(GSArticle.replace(comment + src, body), comment + src);
	assert.equal(GSArticle.replace(src, body), src);
	assert.equal(GSArticle.parse(body).blocks.length, 2);
	assert.throws(() => GSArticle.replace(src, body + '<p id="anchor_001">C</p>'));
});

const manager = require("../src/jobs");

function jobFixture(t) {
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-jobs-"));
	t.after(() => fs.rmSync(website, {recursive: true, force: true}));
	const options = fs.existsSync(path.join(projectRoot, "config.local.json")) ? require("../config.local.json") : require("../config.example.json");
	const site = path.resolve(projectRoot, options.website);
	for (const name of ["Assets/js/core.js", "Assets/js/config.js", "Page", "DB/Menu", "DB/Skills", "DB/Combo", "DB/HUD", "JobGuide.html", "CraftingGatheringGuide.html", "sitemap.xml"]) {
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
		assert.match(changes[0].after, /&lt;test&gt; &amp;<\/p>\s*<p>проверка/);
	}
	const paladin = jobs.find(job => job.code === "PLD");
	const plan = values => manager.plan(root, {version, create: false, job: {...paladin, ...values}});
	assert.throws(() => plan({role: "Healer"}));
	assert.throws(() => plan({links: ["javascript:alert(1)", ""]}));
	assert.throws(() => plan({slug: "../Test"}));
	assert.throws(() => plan({pve: false, pvp: false}));
	const hidden = plan({pvp: false, hud: false, combo: false});
	const page = hidden.changes.find(change => change.name === "Page/PLD.html").after;
	assert.match(page, /data-mode="pvp" hidden disabled style="display:none"/);
	assert.doesNotMatch(page, /anchor_hud|anchor_pve_combo/);
	assert.match(page, /data-skill-cards/);
	assert.ok(!hidden.changes.some(change => change.name.endsWith(".json")));
	const renamed = plan({label: "Test Paladin"});
	assert.ok(renamed.changes.some(change => change.name === "DB/Menu/Menu.json" && change.after.includes("Test Paladin")));
	assert.ok(renamed.changes.some(change => change.name === "JobGuide.html" && change.after.includes("Test Paladin<small>PLD")));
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
		if (role === "LimitedJob") {
			assert.throws(() => manager.plan(website, {...input, job: {...job, role}}), /Limited Job/);
			continue;
		}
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
	assert.match(page, /data-skill-cards/);
	assert.match(page, /src="\/Assets\/js\/core\.js/);
	assert.doesNotMatch(page, /<tr|CoreDB/);
	assert.match(page, /id="anchor_hud"/);
	assert.match(page, /id="anchor_pve_combo"/);
	assert.doesNotMatch(page, /Paladin|PLD/);
	const combo = await (await get("/DB/Combo/TestJob.json")).json();
	validateCombo(combo, combo);
	assert.ok(combo.combos[0].steps.every(step => skills[step.skill]));
	const {entries} = await (await get("/__dev/backups")).json();
	assert.equal(entries[0].reason, "jobs");
	assert.equal(entries[0].files.length, 4);
	assert.ok(entries[0].files.some(f => f.name === "Assets/js/core.js"));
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
	const website = fs.mkdtempSync(path.join(projectRoot, ".test-routes-"));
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
	const pages = ["", "JobManager", "SkillEditor", "ComboEditor", "SkillViewer", "GlobalSearch", "GSEditor", "GSEditor/builder", "Backups"];
	for (const page of pages) {
		const url = "/" + page;
		const response = await get(url, {redirect: "manual"});
		assert.equal(response.status, 200, url);
		assert.equal((await get(url, {method: "HEAD"})).status, 200);
		const text = await response.text();
		const file = !page ? "/DEVTools/DEVPage.html" : "/DEVTools/" + (page.includes("/") ? page + ".html" : page + "/index.html");
		const original = fs.readFileSync(path.join(projectRoot, "public", file.slice("/DEVTools/".length)), "utf8");
		assert.equal(text.match(/<title>.*?<\/title>/)[0], original.match(/<title>.*?<\/title>/)[0], url);
		assert.doesNotMatch(text, /Shared\/(live-reload|debug)\.js/, url);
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

const SkillOrder = require("../public/SkillEditor/order");
const {prepare: prepareOrder} = require("../src/skill-order");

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

test("Reordering and deletion preserve pages and update combo references in one checked save", async t => {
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
	assert.deepEqual(files.sort(), [skills, combo].sort());
	assert.equal((await post("save", {token})).status, 422);
	assert.equal((await post("save", {token, replacements: {[first]: "Trait 01"}})).status, 422);
	const patch = {token, replacements: {[first]: second}};
	fs.appendFileSync(path.join(website, combo), "\n");
	assert.equal((await post("save", patch)).status, 409);
	fs.writeFileSync(path.join(website, combo), before[1]);
	assert.deepEqual([skills, combo, page].map(read), before);
	const saved = await post("save", patch);
	assert.equal(saved.status, 200);
	assert.deepEqual((await saved.json()).local, {...localTables(website, manager.catalog(website), manager.catalog(website).records.get("PLD").job)});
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
	assert.equal(read(page), before[2]);
	const {entries} = await (await fetch(origin + "/__dev/backups")).json();
	assert.equal(entries.length, 1);
	assert.deepEqual(entries[0].files.map(f => f.name).sort(), files);
});

test("The editor receives the local rendering functions without altering the site's module", async t => {
	const website = jobFixture(t);
	const server = createServer({website, cdn: false, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const url = "http://127.0.0.1:" + server.address().port + "/Assets/js/core.js";
	const original = fs.readFileSync(path.join(website, "Assets/js/core.js"), "utf8");
	assert.equal(await (await fetch(url)).text(), original);
	const preview = await (await fetch(url + "?devtools")).text();
	assert.ok(preview.startsWith(original));
	assert.match(preview.slice(original.length), /SiteCore = .*groupSkills.*renderCombos.*loadUpdateFlags.*skillStatus.*markSkill/);
});

test("Replacing a removed skill cannot create a self-reference and preserves JSON BOMs", t => {
	const root = jobFixture(t);
	const skills = "DB/Skills/Tank/Paladin.json", combo = "DB/Combo/Paladin.json";
	for (const name of [skills, combo]) {
		const file = path.join(root, name);
		fs.writeFileSync(file, "\uFEFF" + fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
	}
	const source = fs.readFileSync(path.join(root, skills), "utf8");
	const data = JSON.parse(source.slice(1));
	const tag = '"' + require("node:crypto").createHash("sha256").update(source).digest("hex") + '"';
	const removed = "PVE Skill 09", order = SkillOrder.keys(data).filter(key => key !== removed);
	const plan = replacement => prepareOrder(root, {code: "PLD", data, order, replacements: {[removed]: replacement}}, tag);
	assert.throws(() => plan("PVE Skill 21"), /ссылается на себя/);
	const {files} = plan("PVE Skill 02");
	const after = name => files.find(file => file.name === name).after;
	for (const name of [skills, combo]) assert.ok(after(name).startsWith("\uFEFF"));
	assert.equal(JSON.parse(after(combo).slice(1)).combos[0].steps[2].previous, "PVE Skill 02");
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
	assert.throws(() => prepare("PLD", keys => keys.filter(k => !/^PVP Skill \d+$/.test(k))), /PvP/);
	const rdm = prepare("RDM", keys => SkillOrder.move(keys, "PVE Skill 37", 0));
	assert.match(rdm.files.find(f => f.name.endsWith("Combo/RedMage.json")).after, /"alternate":\s*"PVE Skill 01"/);
	const craft = prepare("CRP", keys => keys.filter(k => k !== "Action 01"));
	assert.deepEqual(craft.files.map(file => file.name), ["DB/Skills/Craft.json"]);
	const blu = prepare("BLU", keys => SkillOrder.move(keys, "Action 101", 0));
	assert.equal(JSON.parse(blu.files[0].after)["Action 01"].name, JSON.parse(blu.files[0].before)["Action 101"].name);
});

test("Insert a new PvE skill with a backup, dynamic cards and updated combo references", async t => {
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
	assert.deepEqual(files.sort(), [skills, combo].sort());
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
	assert.match(read(page), /data-skill-cards/);
	assert.doesNotMatch(read(page), /db-skill=/);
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

test("Two additions to a shared craft database leave every page intact", t => {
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
	assert.deepEqual(files.map(f => f.name), [job.skills]);
	const next = JSON.parse(files[0].after);
	assert.equal(Object.keys(next).length, Object.keys(JSON.parse(source)).length + 2);
	assert.ok(!files[0].after.includes("1000002"));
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

const GuideDiff = require("../public/SkillEditor/guide-diff");
const {guideHandler, parseGuide, localTables} = require("../src/se-guide");

const skillRows = names => names.split("").map(name => ({name, content: "Hit", skill_icon: name + ".png"}));

test("Guide comparison distinguishes natural shifts, moves, insertions and removals", () => {
	const compare = (a, b) => GuideDiff.compare(skillRows(a), skillRows(b));
	assert.deepEqual(compare("ABC", "XABC").map(r => r.kind), ["add", "shift", "shift", "shift"]);
	assert.deepEqual(compare("ABC", "AC").map(r => r.kind), ["same", "remove", "shift"]);
	const rows = compare("ABCDE", "DBEC");
	assert.deepEqual(rows.filter(r => r.kind === "remove").map(r => r.from), [1]);
	assert.deepEqual(rows.filter(r => r.b).map(r => r.b.name), [..."DBEC"]);
	const moved = compare("ABCDE", "ACDEB").filter(r => r.kind === "move");
	assert.deepEqual(moved.map(r => [r.a.name, r.from, r.to]), [["B", 2, 5]]);
	assert.ok(compare("AA", "AA").every(row => row.kind === "review"));
});

test("Guide matching checks ranks before names, handles punctuation and suggests icon matches", () => {
	const rank = (name, level) => ({name, content: "Effect", level});
	const se = [rank("Skill", "100")];
	const local = [rank("Skill", "78"), rank("Skill II", "90"), rank("Skill III", "100")];
	const rows = GuideDiff.compare(local, se);
	const candidate = rows.find(row => row.kind === "review");
	assert.deepEqual([candidate.from, candidate.to], [3, 1]);
	assert.equal(rows.filter(row => row.kind === "move").length, 0);
	local[2].name = "Skill";
	assert.deepEqual(GuideDiff.compare(local, se).map(r => r.kind), ["remove", "remove", "shift"]);
	const [matched] = GuideDiff.compare([rank("Arm’s Length", "32")], [rank("Arm's Length", "32")]);
	assert.equal(matched.kind, "same");
	assert.deepEqual(matched.fields, []);
	assert.deepEqual(GuideDiff.compare([rank("Arm\x60s Length", "32")], [rank("Arm's Length", "32")])[0].fields, []);
	const [a] = skillRows("A");
	assert.equal(GuideDiff.compare([a], [{...a, name: "Renamed"}])[0].kind, "review");
});

test("Guide compares numbers across languages and detects even text-only SE edits", () => {
	const [row] = skillRows("A");
	const ru = {...row, content: "Урон 5000<br>120 сек.", cast: "Мгновенная", recast: "2.5 сек."};
	const en = {...row, content: "Hit 5,000\n120s", cast: "Instant", recast: "2.5s"};
	assert.deepEqual(GuideDiff.compare([ru], [en])[0].fields, []);
	assert.deepEqual(GuideDiff.compare([ru], [{...en, content: "Hit 5,000\n135s"}])[0].fields, ["numbers"]);
	assert.deepEqual(GuideDiff.compare([en], [{...en, content: "Heal 5,000\n120s"}], true)[0].fields, ["content"]);
	const draft = GuideDiff.imported({...en, owners: "Gladiator"}, "PLD");
	assert.equal(draft.job_icon, "GLA");
	assert.equal(draft.content, "Hit 5,000<br>120s");
});

test("Guide highlights only changed numbers, keeping the rest aligned", () => {
	const changed = (a, b) => GuideDiff.changedNumbers(a, b).map(indices => [...indices]);
	const ru = "10 сек.<br/>33%<br>10 сек.<br>15 сек.<br/>120 сек.";
	const en = "10s\n33%\n10s\n15s\n135s";
	assert.deepEqual(changed(ru, en), [[4], [4]]);
	assert.deepEqual(changed("5000 · 2,5 · 30", "5,000 · 2.5 · 30"), [[], []]);
	assert.deepEqual(changed("10 · 15", "10 · 33 · 15"), [[], [1]]);
	assert.deepEqual(changed("10 · 33 · 15", "10 · 15"), [[1], []]);
	assert.deepEqual(changed("10 · 10", "15 · 10"), [[0], [0]]);
	assert.deepEqual(changed("", "10"), [[], [0]]);
});

test("Guide compares English and translated types and timings on both sides", () => {
	for (const [en, ru] of [["Spell", "Заклинание"], ["Ability", "Способность"], ["Weaponskill", "Боевой навык"]]) {
		const se = {name: "Holy Spirit", classification: en, cast: "Instant", recast: "2.5s"};
		const db = {...se, classification: ru, cast: "Мгновенная", recast: "2,5 сек."};
		for (const [a, b] of [[se, se], [db, se], [se, db]]) {
			const [pair] = GuideDiff.compare([a], [b]);
			assert.deepEqual(pair.fields, []);
			assert.equal(GuideDiff.marker(pair, SkillData.labels), null);
		}
	}
	const local = {classification: "Spell", cast: "Instant", recast: "12s"};
	const remote = {classification: "Ability", cast: "1.5s", recast: "15s"};
	assert.deepEqual(GuideDiff.differences(local, remote), ["classification", "cast", "recast"]);
});

test("Guide treats CDN names as metadata and compares one normalized radius shape", () => {
	const local = {name: "Fast Blade", skill_icon: "local.png", radius_img: "R1"};
	const se = {name: local.name, skill_icon: "https://lds-img.finalfantasyxiv.com/d/other.png",
		shape: "https://lds-img.finalfantasyxiv.com/promo/h/R/bp6MGINkQrmc56o57kb0tsoeJk.png?v=2"};
	const circle = {...se, shape: "fxM1grTWkjBM28iusm62Gpsp0A.png"};
	const fields = (a, b, history) => GuideDiff.compare([a], [b], history)[0].fields;
	assert.deepEqual(fields(local, se), []);
	assert.deepEqual(fields(local, circle), ["radius_img"]);
	assert.deepEqual(fields(se, {...se, shape: "R1.png", skill_icon: "new.png"}, true), []);
	assert.deepEqual(fields(se, circle, true), ["radius_img"]);
	assert.equal(GuideDiff.imported(circle, "PLD").radius_img, "R2");
	assert.equal(GuideDiff.shapeCode({shape: "unknown.png"}), undefined);
});

test("Guide list marks by section and draft key, including role skills", () => {
	const [a, b, c] = skillRows("ABC");
	const data = {"PVE Skill 01": a, "PVE Skill 02": b, "PVP Skill 01": a, "RT Tank 01": c};
	const remote = {"PVE Skill": [{...a, content: "Hit 20"}], "PVP Skill": [a], "Role Traits": [c]};
	const marks = () => GuideDiff.indexByKey(Object.keys(data), data, remote);
	const badge = pair => GuideDiff.marker(pair, SkillData.labels);
	const pairs = marks();
	assert.equal(badge(pairs.get("PVE Skill 01")).type, "change");
	assert.equal(badge(pairs.get("PVE Skill 02")).type, "remove");
	assert.equal(badge(pairs.get("PVP Skill 01")), null);
	assert.equal(pairs.get("RT Tank 01").b, c);
	data["PVE Skill 01"] = {...a, content: "Удар 20"};
	assert.equal(badge(marks().get("PVE Skill 01")), null);
	remote["PVE Skill"] = [b, a];
	assert.ok([...marks().values()].some(pair => badge(pair)?.type === "move"));
});

test("Guide effect reviews hide only the exact description pair and survive renumbering", () => {
	const local = {name: "Gibbet", level: "70", recast: "2.5 сек.", content: "Удар 500<br>Дополнение 120"};
	const remote = {name: "Gibbet", level: "70", recast: "2.5s", content: "Hit 500"};
	const group = "PVE Skill";
	const [initial] = GuideDiff.compare([local], [remote], false, group);
	assert.deepEqual(initial.fields, ["numbers"]);
	const reviews = [initial.review];
	const compare = (a, b, section = group) => GuideDiff.compare([a], [b], false, section, reviews)[0];
	const accepted = compare(local, remote);
	assert.equal(accepted.reviewed, true);
	assert.equal(GuideDiff.marker(accepted, SkillData.labels), null);
	assert.deepEqual(compare({...local, recast: "5 сек."}, remote).fields, ["recast"]);
	assert.deepEqual(compare(local, {...remote, content: "Other 500"}).fields, ["numbers"]);
	assert.deepEqual(compare(local, remote, "PVP Skill").fields, ["numbers"]);
	const key = "PVE Skill 34";
	const pair = GuideDiff.indexByKey([key], {[key]: local}, {[group]: [remote]}, reviews).get(key);
	assert.equal(pair.reviewed, true);
	GuideDiff.updateFields(pair, {...local, content: local.content + "!"}, reviews);
	assert.deepEqual(pair.fields, ["numbers"]);
	GuideDiff.updateFields(pair, local, reviews);
	assert.deepEqual(pair.fields, []);
	assert.deepEqual(GuideDiff.compare([local], [remote], true, group, reviews)[0].fields, ["recast", "content"]);
});

function demoGuide() {
	const sections = ["onlyaction", "rollcommonaction", "onlytrait", "rollcommontrait",
		"pvp_onlyaction", "pvp_limitbreak", "pvp_commononlyaction", "pvp_roleaction"];
	return '<html><title>Job Guide: Paladin | Test</title>' + sections.map(anchor =>
		'<h3 id="anchor__' + anchor + '"></h3><table class="job__table"><tr class="job__thead"><th>Name</th></tr>' +
		'<tr id="repeat_01"><td class="skill"><img src="https://lds-img.finalfantasyxiv.com/d/test.png"><strong>A &amp; B</strong></td>' +
		'<td class="jobclass"><img data-tooltip="Gladiator">Lv. 5</td><td class="recast">2.5s</td>' +
		'<td class="distant_range">3y<br>0y</td><td class="content">Hit<br>Next</td></tr></table>'
	).join("") + "</html>";
}

test("SE parser separates eight tables even with repeated ids, rejects damaged responses", () => {
	const html = demoGuide(), tables = parseGuide(html, "paladin");
	assert.equal(Object.keys(tables).length, 8);
	const row = tables["PVE Skill"][0];
	assert.deepEqual([row.name, row.level, row.range, row.radius, row.content], ["A & B", "5", "3y", "0y", "Hit\nNext"]);
	assert.throws(() => parseGuide(html, "warrior"));
	assert.throws(() => parseGuide(html.replace("</html>", ""), "paladin"));
	assert.throws(() => parseGuide(html.replace('class="content"', 'class="other"'), "paladin"));
	const local = require("../src/site-data").tablesFor({code: "PLD"}, {}, ["Role Action 06", "Role Action 02"]);
	assert.deepEqual(local["Role Action"], ["Role Action 06", "Role Action 02"]);
});

test("Effect reviews persist locally per job, can be undone and never fetch the guide", async t => {
	const root = jobFixture(t);
	const makeHandler = () => guideHandler(root, root, async () => assert.fail("Unexpected download"));
	let handle = makeHandler();
	const dir = path.join(root, "temp", "SquareEnix");
	fs.mkdirSync(dir, {recursive: true});
	const snapshot = JSON.stringify({tables: parseGuide(demoGuide(), "paladin")});
	const file = path.join(dir, "PLD.json");
	fs.writeFileSync(file, snapshot);
	const review = {group: "PVE Skill", name: "A & B", level: "5", local: "Удар 10", remote: "Hit\nNext"};
	async function call(decision, job = "PLD", origin = "http://localhost:5500") {
		let body;
		const req = {
			method: decision ? "POST" : "GET",
			headers: {host: "localhost:5500", origin, "x-devtools": "skills", "content-type": "application/json"},
			async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(decision)); },
		};
		await handle(req, {setHeader() {}, end(text) { body = JSON.parse(text); }},
			"/__dev/skills/guide/" + job + (decision ? "/review" : "/local"));
		return body.reviews;
	}
	const check = {review, checked: true};
	await assert.rejects(call(check, "PLD", "https://example.org"), {status: 403});
	await assert.rejects(call({...check, review: {...review, remote: "stale"}}), {status: 409});
	await assert.rejects(call({...check, review: {...review, group: "../test"}}), {status: 422});
	assert.deepEqual(await call(check), [review]);
	handle = makeHandler();
	assert.deepEqual(await call(), [review]);
	assert.deepEqual(await call(null, "WAR"), []);
	assert.deepEqual(await call({review, checked: false}), []);
	assert.deepEqual(await call(), []);
	assert.equal(fs.readFileSync(file, "utf8"), snapshot);
});

test("Snapshots are explicit and protected from stale requests, parse failures and cross-origin updates", async t => {
	const root = jobFixture(t);
	const local = path.join(root, "DB/Skills/Tank/Paladin.json");
	const before = fs.readFileSync(local, "utf8");
	const file = path.join(root, "temp/SquareEnix/PLD.json");
	let html = demoGuide(), downloads = 0;
	const handle = guideHandler(root, root, async url => {
		downloads++;
		assert.equal(url, "https://eu.finalfantasyxiv.com/jobguide/paladin/");
		return html;
	});
	const call = async (method, headers = {}, job = "PLD") => {
		let body;
		await handle({method, headers: {host: "localhost:5500", origin: "http://localhost:5500", "x-devtools": "skills", ...headers}},
			{setHeader() {}, end(text) { body = JSON.parse(text); }}, "/__dev/skills/guide/" + job);
		return body;
	};
	await assert.rejects(call("GET", {}, "../PLD"), {status: 403});
	await assert.rejects(call("GET", {"x-devtools": ""}), {status: 403});
	const refresh = () => call("GET", {}, "PLD/refresh");
	const localOnly = () => call("GET", {}, "PLD/local");
	assert.equal((await localOnly()).snapshot, null);
	assert.equal((await call("GET")).snapshot, null);
	assert.equal(downloads, 0);
	const [first, concurrent] = await Promise.all([refresh(), refresh()]);
	assert.equal(downloads, 1);
	assert.equal(concurrent.token, first.token);
	assert.equal(first.previous, null);
	assert.deepEqual((await localOnly()).snapshot, first.snapshot);
	assert.equal(downloads, 1);
	assert.ok(!fs.existsSync(file));
	assert.equal(first.local["PVE Skill"][0], "PVE Skill 01");
	const next = await refresh();
	await assert.rejects(call("POST", {"if-match": first.token}), {status: 409});
	await assert.rejects(call("POST", {"if-match": next.token, origin: "https://example.org"}), {status: 403});
	await call("POST", {"if-match": next.token});
	const saved = fs.readFileSync(file, "utf8");
	html = "<html>Maintenance</html>";
	const disk = await localOnly();
	assert.deepEqual(disk.snapshot, next.snapshot);
	assert.equal(disk.saved, true);
	assert.equal(disk.token, null);
	assert.equal(downloads, 2);
	await assert.rejects(refresh(), {status: 502});
	assert.deepEqual((await localOnly()).snapshot, next.snapshot);
	assert.equal(downloads, 3);
	assert.equal(fs.readFileSync(file, "utf8"), saved);
	html = demoGuide().replace(/<h3 id="anchor__pvp_roleaction"[\s\S]*?<\/table>/, "");
	const incomplete = await refresh();
	assert.equal(incomplete.token, null);
	await assert.rejects(call("POST", {"if-match": next.token}), {status: 409});
	assert.equal(fs.readFileSync(file, "utf8"), saved);
	html = demoGuide().replace("Hit", "Heal");
	const latest = await refresh();
	assert.deepEqual(latest.previous, next.snapshot);
	assert.notDeepEqual(latest.snapshot.tables, next.snapshot.tables);
	assert.equal(fs.readFileSync(file, "utf8"), saved);
	assert.equal(fs.readFileSync(local, "utf8"), before);
});

test("Individual role reordering is rejected without modifying the shared database or pages", async t => {
	const website = jobFixture(t);
	const server = createServer({website, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const read = file => fs.readFileSync(path.join(website, file), "utf8");
	const pathDB = "DB/Skills/RoleActions.json";
	const db = read(pathDB), other = read("Page/WAR.html"), page = read("Page/PLD.html");
	const response = await fetch(origin + "/" + pathDB);
	const data = await response.json();
	const {PLD: keys} = await (await fetch(origin + "/__dev/skills/roles")).json();
	const order = SkillOrder.move(keys, keys[0], 2);
	const post = (stage, extra = {}) => fetch(origin + "/__dev/skills/" + stage, {
		method: "POST", headers: {origin, "X-DevTools": "skills", "Content-Type": "application/json", "If-Match": response.headers.get("etag")},
		body: JSON.stringify({code: "roles", rolePage: {keys, code: "PLD"}, data, order, ...extra}),
	});
	assert.equal((await post("plan", {order: order.slice(1)})).status, 422);
	assert.equal((await post("plan", {order: [...order].reverse()})).status, 422);
	assert.equal((await post("plan", {order: [order[1], ...order.slice(1)]})).status, 422);
	assert.equal((await post("plan")).status, 422);
	assert.equal((await post("save")).status, 422);
	assert.equal(read(pathDB), db);
	assert.equal(read("Page/WAR.html"), other);
	assert.equal(read("Page/PLD.html"), page);
	const {entries} = await (await fetch(origin + "/__dev/backups")).json();
	assert.equal(entries.length, 0);
});

test("Only the newest live CSS update may replace a working stylesheet", async () => {
	const links = new Set();
	const location = {origin: "http://localhost", href: "http://localhost/"};
	function link() {
		return {href: location.href + "style.css", dataset: {}, cloneNode: link,
			after: item => links.add(item), remove() { links.delete(this); }};
	}
	const original = link();
	links.add(original);
	let stream;
	const document = {
		currentScript: {dataset: {page: "/index.html", since: "start"}}, scripts: [], addEventListener() {}, getElementById: () => null,
		querySelectorAll: selector => [...links].filter(item => !selector.includes(":not") || !("livePending" in item.dataset)),
	};
	require("node:vm").runInNewContext(fs.readFileSync(path.join(projectRoot, "public/Shared/live-reload.js"), "utf8"), {
		document, location, URL, window: {addEventListener() {}}, console,
		EventSource: class { constructor() { stream = this; } },
		PerformanceObserver: class { observe() {} },
	});
	let revision = 0;
	async function update() {
		stream.onmessage({data: JSON.stringify({cursor: String(++revision), files: ["/style.css"]})});
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(links.size, 2);
		return [...links].at(-1);
	}
	const stale = await update(), newer = await update();
	stale.onload();
	newer.onerror();
	assert.deepEqual([...links], [original]);
	const last = await update();
	last.onload();
	assert.deepEqual([...links], [last]);
	assert.ok(!("livePending" in last.dataset));
});

test("Live reload does not loop during startup, after reload, or on SSE reset", async () => {
	const source = fs.readFileSync(path.join(projectRoot, "public/Shared/live-reload.js"), "utf8");
	const window = new EventTarget();
	const elements = new Map();
	let stream, reloads = 0, now = 0;
	const location = {href: "http://127.0.0.1:5500/Page/PLD", reload() { reloads++; }};
	const document = {
		currentScript: {dataset: {page: "/Page/PLD.html", since: "a"}}, scripts: [], readyState: "interactive",
		addEventListener() {}, getElementById: id => elements.get(id), createElement: () => ({style: {}}),
		body: {append: el => elements.set(el.id, el)}, querySelectorAll: () => [],
	};
	window.performance = {getEntriesByType: () => [{type: "reload"}], now: () => now};
	require("node:vm").runInNewContext(source, {
		document, location, window, Event, console, URL,
		EventSource: class { constructor() { stream = this; } },
		PerformanceObserver: class { observe() {} },
	});
	let revision = 0;
	async function change(reset = false) {
		stream.onmessage({data: JSON.stringify({files: ["/Page/PLD.html"], cursor: String(++revision), reset})});
		await new Promise(resolve => setImmediate(resolve));
	}
	await change();
	document.readyState = "complete";
	now = 500;
	await change();
	now = 5000;
	elements.set("page-preloader", {classList: {contains: () => false}});
	await change();
	elements.delete("page-preloader");
	await change(true);
	assert.equal(reloads, 0);
	assert.ok(elements.has("reload-notice"));
	// В новом поиске dialog остаётся в DOM и меняет open, а не style.display.
	const dialog = {open: true, style: {display: ""}};
	elements.set("searchPopup", dialog);
	await change();
	assert.equal(reloads, 0);
	dialog.open = false;
	await change();
	await change();
	assert.equal(reloads, 1);
});

test("Live reload keeps the skill search open on PLD, including after an SSE reset", async () => {
	const popup = {style: {display: "flex"}};
	const elements = new Map([["searchPopup", popup]]);
	const location = {href: "http://127.0.0.1:5500/Page/PLD", origin: "http://127.0.0.1:5500",
		reload() { reloads++; }};
	let reloads = 0, stream, observer;
	const document = {
		currentScript: {dataset: {page: "%2FPage%2FPLD.html", since: "start"}},
		scripts: [], addEventListener() {}, querySelectorAll: () => [],
		getElementById: id => elements.get(id), createElement: () => ({style: {}}),
		body: {append: el => elements.set(el.id, el)},
	};
	require("node:vm").runInNewContext(fs.readFileSync(path.join(projectRoot, "public/Shared/live-reload.js"), "utf8"), {
		document, location, URL, Event, console, window: new EventTarget(),
		EventSource: class { constructor() { stream = this; } },
		PerformanceObserver: class { constructor(fn) { observer = fn; } observe() {} },
	});
	const catalog = "/CDN/data/GlobalSearch.json";
	observer({getEntries: () => [{name: location.origin + catalog}]});
	let revision = 0;
	async function change(files, reset = false) {
		stream.onmessage({data: JSON.stringify({cursor: String(++revision), files, reset})});
		await new Promise(resolve => setImmediate(resolve));
	}
	await change(["/Page/WAR.html"]);
	assert.equal(elements.has("reload-notice"), false);
	await change([catalog]);
	assert.equal(reloads, 0);
	const notice = elements.get("reload-notice");
	assert.ok(notice);
	assert.ok(notice.title.includes(catalog));
	await change([], true);
	assert.equal(reloads, 0);
	assert.equal(elements.get("reload-notice"), notice);
	popup.style.display = "none";
	elements.set("guide-search-panel", {hidden: false});
	await change(["/Page/PLD.html"]);
	assert.equal(reloads, 0);
	elements.delete("guide-search-panel");
	elements.set("search", {value: "Fast", classList: {contains: name => name === "search-input"}});
	await change(["/Page/PLD.html"]);
	assert.equal(reloads, 0);
	elements.get("search").value = "";
	notice.onclick();
	assert.equal(reloads, 1);
});

test("Global Search follows database order and rejects missing skills", t => {
	const {buildIndex, compare} = require("../src/global-search");
	const root = jobFixture(t);
	const file = path.join(root, "Page/PLD.html");
	const page = fs.readFileSync(file, "utf8");
	const index = buildIndex(root);
	const paladin = rows => rows.find(job => job.page_job === "PLD").skills;
	assert.equal(paladin(index)[0].skill, "Fast Blade");
	const skills = code => index.find(job => job.page_job === code).skills;
	assert.deepEqual(skills("PLD").filter(row => row.skill === "Fast Blade").map(row => row["db-skill"]),
		["PVE Skill 01", "PVP Skill 01"]);
	assert.ok(skills("PLD").some(row => row.level === "PvP · LB" && row.skill === "Phalanx"));
	assert.ok(!skills("AST").some(row => row["db-skill"].startsWith("Arcana ")));
	assert.equal(skills("BLU")[0].level, "№ 1");
	assert.ok(skills("BST").some(row => row["db-skill"] === "TemperedRelease 01" && row.level === "Borrow"));
	assert.ok(!index.some(job => job.page_job === "CRP"));
	const skillsFile = path.join(root, "DB/Skills/Tank/Paladin.json");
	const rows = Object.entries(JSON.parse(fs.readFileSync(skillsFile, "utf8")));
	const i = rows.findIndex(([k]) => k === "PVE Skill 01");
	[rows[i], rows[i+1]] = [rows[i+1], rows[i]];
	const db = Object.fromEntries(rows);
	fs.writeFileSync(skillsFile, JSON.stringify(db));
	const reordered = buildIndex(root);
	assert.equal(paladin(reordered)[0].skill, paladin(index)[1].skill);
	assert.equal(compare(index, reordered).length, 2);
	assert.equal(fs.readFileSync(file, "utf8"), page);
	for (const [key, value] of [["PVE Skill 999", {}], ["PVP Skill xx", db["PVP Skill 01"]]]) {
		fs.writeFileSync(skillsFile, JSON.stringify({...db, [key]: value}));
		assert.throws(() => buildIndex(root), new RegExp(key));
	}
});

test("Global Search checks both versions, saves only local CDN and restores from isolated history", async t => {
	const website = jobFixture(t);
	const cdn = path.join(website, "test-cdn");
	const file = path.join(cdn, "data/GlobalSearch.json");
	fs.mkdirSync(path.dirname(file), {recursive: true});
	const previous = "[]\r\n";
	fs.writeFileSync(file, previous);
	const server = createServer({website, cdn, liveReload: false}, website);
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	t.after(() => server.close());
	const origin = "http://127.0.0.1:" + server.address().port;
	const api = origin + "/__dev/search";
	const load = async () => (await fetch(api)).json();
	const save = (token, source = origin) => fetch(api, {method: "POST",
		headers: {origin: source, "X-DevTools": "search", "If-Match": token}});
	const plan = await load();
	assert.ok(plan.connected && plan.changes.length);
	assert.equal(fs.readFileSync(file, "utf8"), previous);
	assert.equal((await save(plan.token, "http://example.org")).status, 403);
	fs.writeFileSync(file, "[]");
	assert.equal((await save(plan.token)).status, 409);
	fs.writeFileSync(file, previous);
	const skills = path.join(website, "DB/Skills/Tank/Paladin.json");
	const source = fs.readFileSync(skills, "utf8");
	fs.writeFileSync(skills, source.replace("Fast Blade", "Test Blade"));
	assert.equal((await save(plan.token)).status, 409);
	fs.writeFileSync(skills, source);
	assert.equal((await save(plan.token)).status, 200);
	assert.deepEqual(JSON.parse(fs.readFileSync(file)), plan.index);
	assert.deepEqual((await load()).changes, []);
	assert.equal((await save(plan.token)).status, 409);
	const history = api + "/backups";
	const {entries, names} = await (await fetch(history)).json();
	const name = "data/GlobalSearch.json", id = entries[0].id;
	assert.deepEqual(names, [name]);
	assert.equal(entries.length, 1);
	const post = (suffix, body) => fetch(history + suffix, {method: "POST",
		headers: {origin, "X-DevTools": "backups", "Content-Type": "application/json"}, body: JSON.stringify(body)});
	assert.equal((await post("", {names: ["data/UpdateFlags.json"]})).status, 400);
	const preview = await (await fetch(history + "/preview?" + new URLSearchParams({id, name}))).json();
	assert.equal(preview.saved, previous);
	assert.equal((await post("/restore", {id, name, token: preview.token})).status, 200);
	assert.equal(fs.readFileSync(file, "utf8"), previous);
});

test("Editor keeps role keys stable and rejects deletion of keys referenced by core.js", t => {
	const root = jobFixture(t);
	const file = "DB/Skills/RoleActions.json";
	const source = fs.readFileSync(path.join(root, file), "utf8");
	const data = JSON.parse(source);
	const tag = '"' + require("node:crypto").createHash("sha256").update(source).digest("hex") + '"';
	const keys = SkillOrder.keys(data);
	const remove = k => prepareOrder(root, {code: "roles", data, order: keys.filter(id => id !== k)}, tag);
	for (const key of ["Role Action 23", "PVP Role Action 01"]) assert.throws(() => remove(key), /core.js/);
	const {files} = remove("Role Action 01");
	assert.deepEqual(files.map(item => item.name), [file]);
	const next = JSON.parse(files[0].after);
	assert.ok(!next["Role Action 01"]);
	assert.deepEqual(next["Role Action 02"], data["Role Action 02"]);
	const template = "Role Action 01", key = "Role Action 1000001";
	const add = SkillOrder.newRow(data[template], {name: "New", content: "Test"});
	const draft = SkillOrder.insert(data, template, key, add);
	const input = {code: "roles", data: draft, order: SkillOrder.keys(draft), additions: {[key]: template}};
	const result = JSON.parse(prepareOrder(root, input, tag).files[0].after);
	assert.deepEqual(result["Role Action 25"], add);
	assert.deepEqual(result["Role Action 23"], data["Role Action 23"]);
	assert.throws(() => prepareOrder(root, {...input, order: SkillOrder.move(input.order, key, 0)}, tag), /Порядок/);
});

test("Role and spell order matches magical DPS and limited jobs", t => {
	const root = jobFixture(t);
	const state = manager.catalog(root);
	const {rolePages, tablesFor} = require("../src/site-data");
	const pages = rolePages(root, state);
	assert.deepEqual(pages.BLU, ["23", "24", "11", "10", "12"].map(n => "Role Action " + n));
	assert.deepEqual(pages.BLM.slice(0, 5), pages.BLU);
	assert.deepEqual(pages.BST, []);
	assert.ok(pages.DNC.includes("RT MeleeDPS 01"));
	const spells = {"Action 01": {number: "12", name: "First", skill_icon: "abc.png"},
		"Action 02": {number: "2", name: "Second", skill_icon: "def.png"}};
	assert.deepEqual(tablesFor({code: "BLU"}, spells).Action, ["Action 02", "Action 01"]);
	SkillData.checkNumbers(spells);
	spells["Action 02"].number = "12";
	assert.throws(() => SkillData.checkNumbers(spells), /номер/);
});

test("Job editing preserves the registry boundaries, guide markup and feature links", t => {
	const root = jobFixture(t);
	const {jobs, version, core, registryBlock} = manager.catalog(root);
	for (const job of jobs) {
		const plan = values => manager.plan(root, {version, create: false, job: {...job, ...values}});
		const renamed = plan({label: "Test Name"});
		const updated = renamed.changes.find(row => row.name === "Assets/js/core.js").after;
		assert.ok(updated.endsWith(core.slice(core.indexOf(registryBlock) + registryBlock.length)));
		const catalog = renamed.changes.find(row => row.name.endsWith("Guide.html"));
		assert.ok(catalog.after.includes('data-code="' + job.code + '"'));
		assert.match(catalog.after, /<span>Test Name ?<small>/);
		if (!job.tabs) continue;
		const toggled = {...job, combo: !job.combo, hud: !job.hud};
		const page = plan(toggled).changes.find(row => row.name.endsWith(job.code + ".html")).after;
		const restored = require("../src/job-pages").editPage(page, toggled, job);
		if (job.code === "MNK") assert.match(restored, /#anchor_pve_combo">Формы/);
		for (const [key, anchor] of [["combo", "anchor_pve_combo"], ["hud", "anchor_hud"]]) {
			assert.equal(page.includes('href="#' + anchor + '"'), !job[key]);
			assert.equal(page.includes('id="' + anchor + '"'), !job[key]);
		}
	}
});

function tradeGuide(label, craft) {
	const extra = craft ? "anchor__meisteraction" : "anchor_addaction";
	const sections = ["anchor__onlyaction", extra, "anchor__trait"];
	return '<html><title>Crafting and Gathering Guide: ' + label + ' | Test</title>' + sections.map((anchor, i) =>
		'<h3 id="' + anchor + '"></h3><table class="guide-table"><tr><th>Name</th></tr>' +
		'<tr class="new"><td colspan="9">New</td></tr>' +
		'<tr id="action__01"><td class="skill"><img src="https://lds-img.finalfantasyxiv.com/d/test.png"><strong>Example</strong></td>' +
		'<td class="jobclass"><img data-tooltip="' + label + '">Lv. 5</td>' +
		(i === 2 ? "" : (craft ? "" : '<td class="classification"><p>DoL Ability</p></td><td class="recast">2s</td>') +
			'<td class="cost">' + (i ? "-" : "50") + '</td>') +
		'<td class="content">Test 5</td></tr></table>'
	).join("") + "</html>";
}

test("Lodestone compares crafting and gathering with separate snapshots and reviews per job", async t => {
	const root = jobFixture(t);
	const jobs = manager.catalog(root).jobs.filter(job => ["Craft", "Gathering"].includes(job.role));
	assert.ok(jobs.length >= 11);
	let downloads = 0;
	const handle = guideHandler(root, root, async url => {
		const job = jobs.find(j => url === "https://eu.finalfantasyxiv.com/crafting_gathering_guide/" + j.slug.toLowerCase() + "/");
		assert.ok(job, url);
		downloads++;
		return tradeGuide(job.label, job.role === "Craft");
	});
	const call = async (code, action, review, token) => {
		let body;
		const req = {
			method: token || review ? "POST" : "GET",
			headers: {host: "localhost", origin: "http://localhost", "x-devtools": "skills", "content-type": "application/json", "if-match": token},
			async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({checked: true, review})); },
		};
		await handle(req, {setHeader() {}, end(text) { body = JSON.parse(text); }}, "/__dev/skills/guide/" + code + action);
		return body;
	};
	for (const {code, role} of jobs) {
		const craft = role === "Craft";
		assert.equal((await call(code, "/local")).snapshot, null);
		const {snapshot, token, local} = await call(code, "/refresh");
		assert.ok(token);
		const tables = snapshot.tables;
		assert.deepEqual(Object.keys(tables), Object.keys(local));
		assert.equal(tables.Action[0].cost, craft ? "50 CP" : "50 GP");
		const group = craft ? "Specialist Actions" : "Gatherer Role";
		const review = {group, name: "Example", level: "5", local: "Тест 4", remote: "Test 5"};
		await call(code, "/review", review);
		await call(code, "", null, token);
		const saved = await call(code, "/local");
		assert.deepEqual(saved.reviews, [review]);
		assert.deepEqual(saved.snapshot, snapshot);
	}
	assert.equal(downloads, jobs.length);
	assert.throws(() => parseGuide(tradeGuide("Miner", false), "miner", "Craft"));
	await assert.rejects(call("BLU", "/refresh"), {status: 422});
});

test("Gathering comparison resolves shared fields and equivalent costs and categories", () => {
	const remote = {name: "Example", classification: "DoL Ability", cost: "-", recast: "2s", content: "Test 3"};
	const local = {name: {MIN: "Example", BTN: "Other"}, classification: "DoL cпособность", cost: "0 GP", recast: "2 сек.",
		content: {MIN: "Тест 3", BTN: "Тест 4"}, skill_icon: {MIN: "a.png", BTN: "b.png"}};
	const key = "Action 01";
	const matches = GuideDiff.indexByKey([key], {[key]: local}, {Action: [remote]}, [], row => SkillData.forJob(row, "MIN"));
	assert.equal(matches.get(key).kind, "same");
	assert.deepEqual(matches.get(key).fields, []);
	assert.deepEqual(GuideDiff.differences({...remote, cost: "50 GP"}, remote), ["cost"]);
	assert.deepEqual(GuideDiff.differences({...remote, cost: "50 GP"}, {...remote, cost: "50 CP"}), ["cost"]);
});

test("Gathering preview uses job names and local art without changing the saved row or comparison", () => {
	const folder = "/Assets/images/DoHDoL/SkillJob/Gathering/";
	const miner = folder + "17b81385fde3996f5dceec7f69eb6ed921724987.png";
	const botanist = folder + "e7de52995784d0ed4e970d9be795faf5c3eee03a.png";
	const original = Object.freeze({name: "Mountaineer's Gift I", skill_icon: miner, level: "15"});
	const card = Object.freeze({...original, key: "Action 10", ordinal: "10"});
	const shown = SkillData.previewForJob(card, "BTN", original);
	assert.deepEqual(shown, {...card, name: "Pioneer's Gift I", skill_icon: botanist});
	assert.equal(SkillData.forJob(original, "BTN").name, "Mountaineer's Gift I");
	assert.deepEqual(GuideDiff.differences(card, shown), ["name"]);
	for (const job of ["MIN", "FSH", "CRP", "BSM", "ARM", "GSM", "LTW", "WVR", "ALC", "CUL", "PLD"]) {
		assert.deepEqual(SkillData.previewForJob(card, job, original), card);
	}
	for (const action of ["Brazen", "Meticulous"]) {
		const shared = {name: action + " Woodsman", skill_icon: "other.png"};
		assert.equal(SkillData.previewForJob(shared, "MIN", shared).name, action + " Prospector");
		assert.deepEqual(SkillData.previewForJob(shared, "BTN", shared), shared);
	}
});

test("Gathering preview respects manual edits, drafts and explicit job variants", () => {
	const original = {name: "Mountaineer's Gift I", skill_icon: "/Assets/images/DoHDoL/SkillJob/Gathering/17b81385fde3996f5dceec7f69eb6ed921724987.png",
		content: "Mountaineer's Gift I / Brazen Prospector / Meticulous Prospector / Mountaineer's Gift II"};
	const edited = {...original, name: "Custom I", skill_icon: "new.png", content: "Brazen Prospector 10%"};
	assert.deepEqual(SkillData.previewForJob(edited, "BTN", original), edited);
	assert.deepEqual(SkillData.previewForJob(original, "BTN", undefined), original);
	const variants = {name: {BTN: original.name}, skill_icon: {BTN: original.skill_icon}};
	const personal = SkillData.forJob(variants, "BTN");
	assert.deepEqual(SkillData.previewForJob(personal, "BTN", variants), personal);
	const trait = {content: {BTN: "Brazen Prospector 40%", MIN: "Brazen Prospector 30%"}};
	const shown = SkillData.previewForJob(SkillData.forJob(trait, "BTN"), "BTN", trait);
	assert.equal(shown.content, "Brazen Woodsman 40%");
	assert.equal(trait.content.BTN, "Brazen Prospector 40%");
	assert.equal(SkillData.previewForJob(original, "BTN", original).content,
		"Pioneer's Gift I / Brazen Woodsman / Meticulous Woodsman / Mountaineer's Gift II");
	assert.equal(SkillData.previewForJob({...original, level: "43"}, "BTN", original).level, "43");
});

test("Gathering list compares job variants by the original key without hiding actual changes", () => {
	const key = "Action 05";
	const shared = {name: "Mountaineer's Gift I", level: "15", cost: "50 GP", content: "Шанс 10%"};
	const original = {[key]: shared};
	const remote = {...shared, name: "Pioneer's Gift I", content: "Chance 10%"};
	const pair = (row, job = "BTN", reference = remote) =>
		GuideDiff.indexByKey([key], {[key]: row}, {Action: [reference]}, [],
			(value, k) => SkillData.guideForJob(value, job, original[k])).get(key);
	const btn = pair(shared);
	assert.equal(btn.a.name, remote.name);
	assert.equal(btn.a.sourceName, shared.name);
	assert.equal(GuideDiff.marker(btn, SkillData.labels), null);
	assert.equal(GuideDiff.marker(pair(shared, "MIN", shared), SkillData.labels), null);
	assert.deepEqual(pair({...shared, level: "16"}).fields, ["level"]);
	assert.deepEqual(pair(shared, "BTN", {...remote, cost: "60 GP"}).fields, ["cost"]);
	const changed = {...shared, content: "Шанс 20%"};
	GuideDiff.updateFields(btn, SkillData.guideForJob(changed, "BTN", shared));
	assert.deepEqual(btn.fields, ["numbers"]);
	assert.equal(GuideDiff.marker(btn, SkillData.labels).type, "change");
	assert.equal(pair({...shared, name: "Revised"}).kind, "review");
	assert.equal(GuideDiff.compare([shared], [remote], false, "Action")[0].kind, "review");
});

test("Only a shared gathering name can split into MIN and BTN on rename", () => {
	const source = {name: "Shared", content: "Test", skill_icon: "test.png"};
	const original = {"Action 01": source};
	const rename = (name, file = "Gathering.json") => SkillData.validate({"Action 01": {...source, name}}, original, file);
	const name = SkillData.jobNameValue(source.name, "MIN", "New");
	assert.deepEqual(name, {MIN: "New", BTN: "Shared"});
	rename(name);
	assert.throws(() => rename(name, "Fisher.json"));
	assert.throws(() => rename({MIN: "New"}));
	assert.throws(() => rename({...name, BTN: ""}));
	assert.throws(() => rename({...name, CRP: "invalid"}));
	assert.equal(SkillData.jobNameValue("Shared", "CRP", "New"), "New");
	assert.equal(SkillData.jobNameValue("Shared", "MIN", "Shared"), "Shared");
	assert.deepEqual(SkillData.jobNameValue(name, "BTN", "Other"), {MIN: "New", BTN: "Other"});
});

test("An isolated gathering rename with different icons needs manual review", () => {
	const a = {name: "Earlier", level: "15", skill_icon: "one.png", cost: "50 GP", content: "Тест 10%"};
	const b = {...a, name: "Later", skill_icon: "two.png", content: "Test 10%"};
	const compare = row => GuideDiff.compare([a], [row], false, "Action");
	const [pair] = compare(b);
	assert.equal(pair.kind, "review");
	assert.equal(pair.suspect, true);
	assert.equal(compare({...b, level: "16"}).length, 2);
	assert.equal(compare({...b, content: "Test 15%"}).length, 2);
	assert.equal(GuideDiff.compare([a], [b], false, "PVE Skill").length, 2);
});

test("Enabling PvP on an empty job proposes a first row without rewriting available skills", t => {
	const root = jobFixture(t);
	const {jobs} = manager.catalog(root);
	const paladin = jobs.find(j => j.code === "PLD");
	const plan = values => manager.plan(root, {create: false, version: manager.catalog(root).version, job: {...paladin, ...values}});
	const page = plan({pvp: false}).changes.find(item => item.name === "Page/PLD.html");
	fs.writeFileSync(path.join(root, page.name), page.after);
	assert.deepEqual(plan({pvp: true}).changes.map(item => item.name), [page.name]);
	const source = path.join(root, paladin.skills);
	const data = JSON.parse(fs.readFileSync(source, "utf8"));
	for (const key of Object.keys(data)) if (key.startsWith("PVP Skill ")) delete data[key];
	fs.writeFileSync(source, JSON.stringify(data));
	const {changes, warnings} = plan({pvp: true});
	const pending = changes.find(item => item.name === paladin.skills);
	assert.ok(pending);
	assert.match(warnings.join(" "), /PvP/);
	const next = JSON.parse(pending.after);
	assert.ok(SkillData.isSkill(next["PVP Skill 01"]));
	delete next["PVP Skill 01"];
	assert.deepEqual(next, data);
	assert.deepEqual(JSON.parse(fs.readFileSync(source, "utf8")), data);
});

test("Lodestone preview resolves class, job and role icons without using tooltip text as a path", () => {
	const jobs = {BTN: {name: "Botanist"}, WHM: {name: "WhiteMage"}, PLD: {name: "Paladin"}};
	const icons = owners => GuideDiff.ownerIcons(owners, jobs);
	assert.deepEqual(icons("Botanist"), {job_icon: "BTN"});
	assert.deepEqual(icons("White Mage"), {job_icon: "WHM"});
	assert.deepEqual(icons("Gladiator"), {job_icon: "GLA"});
	assert.deepEqual(icons("Healer, Magical Ranged DPS"), {job_class_01: "Healer", job_class_02: "MagicalRangedDPS"});
	assert.deepEqual(icons("../Other"), {});
	assert.deepEqual(icons(undefined), {});
});
