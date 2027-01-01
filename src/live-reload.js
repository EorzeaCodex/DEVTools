"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const childProcess = require("node:child_process");

function openBrowser(url) {
	const [program, ...args] = process.platform === "win32"
		? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
		: [process.platform === "darwin" ? "open" : "xdg-open", url];
	const child = childProcess.spawn(program, args, {windowsHide: true, stdio: "ignore"});
	const warn = () => console.warn("Откройте DEVTools вручную: " + url);
	child.once("error", warn);
	child.once("exit", code => { if (code) warn(); });
	child.unref();
}

function liveReload(server, {website, cdn, readVersion}) {
	const session = crypto.randomUUID();
	const history = [];
	const watchers = [];
	const subscribers = new Set();
	const versions = new Map();
	const pending = new Set();
	let revision = 0;
	let timer;

	// Сигнал fs.watch сам по себе не означает, что содержимое изменилось.
	function notify() {
		timer = undefined;
		const files = [];
		for (const url of pending) {
			try {
				const next = readVersion(url);
				if (versions.get(url) === next) continue;
				versions.set(url, next);
				files.push(url);
			} catch (error) {
				// При атомарной замене исходный файл может ненадолго исчезнуть.
				if (!["ENOENT", "ENOTDIR"].includes(error.code)) console.warn("Live Reload:", error.message);
			}
		}
		pending.clear();
		if (!files.length) return;
		history.push(files);
		if (history.length > 256) history.shift();
		revision++;
		for (const send of subscribers) send();
	}

	function watch(root, prefix, recursive = true) {
		if (!fs.existsSync(root) || fs.lstatSync(root).isSymbolicLink()) return;
		const watcher = fs.watch(root, {recursive, persistent: false}, (_, name) => {
			if (!name) return;
			const url = prefix + name.split(path.sep).join("/");
			if (!versions.has(url)) return;
			pending.add(url);
			clearTimeout(timer);
			timer = setTimeout(notify, 180);
		});
		watcher.on("error", error => console.warn("Live Reload:", error.message));
		watchers.push(watcher);
	}

	server.once("listening", () => {
		watch(website, "/", false);
		for (const dir of ["Assets/js", "Assets/css", "DB", "Page", "GoldSaucer", "Redesign"]) {
			watch(path.join(website, dir), "/" + dir + "/");
		}
		if (cdn) watch(path.join(cdn, "data"), "/CDN/data/");
	});
	server.once("close", () => {
		clearTimeout(timer);
		for (const watcher of watchers) watcher.close();
	});

	function cursor() {
		return session + ":" + revision;
	}

	function changesSince(since) {
		const [id, value] = since.split(":");
		const count = revision - Number(value);
		const reset = id !== session || !Number.isInteger(count) || count < 0 || count > history.length;
		const files = reset || count === 0 ? [] : [...new Set(history.slice(-count).flat())];
		return {cursor: cursor(), reset, files};
	}

	function subscribe(res, since) {
		function send() {
			if (since === cursor() || res.destroyed || res.writableEnded) return;
			const changes = changesSince(since);
			since = changes.cursor;
			if (!res.write("id: " + since + "\ndata: " + JSON.stringify(changes) + "\n\n")) {
				// Медленный клиент продолжит с последнего полученного события.
				res.end();
				subscribers.delete(send);
			}
		}

		res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
		res.write("retry: 2500\n\n");
		subscribers.add(send);
		res.once("close", () => subscribers.delete(send));
		send();
	}

	return {
		track(url, tag) {
			if (!versions.has(url)) versions.set(url, tag);
		},
		changes(req, res) {
			const since = new URL(req.url, "http://localhost").searchParams.get("since") || "";
			if (req.headers.accept === "text/event-stream") {
				return subscribe(res, req.headers["last-event-id"] || since);
			}
			res.setHeader("Content-Type", "application/json");
			res.end(JSON.stringify(changesSince(since)));
		},
		inject(html, url) {
			const tag = '<script defer src="/DEVTools/Shared/live-reload.js" data-since="' + cursor() +
				'" data-page="' + encodeURIComponent(url) + '"></script>';
			return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tag + "</body>") : html + tag;
		},
	};
}

module.exports = {liveReload, openBrowser};
