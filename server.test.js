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
	assert.equal(await (await get("/")).text(), "home");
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
	const url = "http://127.0.0.1:5500/DEVTools/";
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
