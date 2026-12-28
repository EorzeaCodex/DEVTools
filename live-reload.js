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

// Короткие запросы не занимают по постоянному соединению на каждую открытую вкладку.
function liveReload(server, {website, tools, cdn}) {
	const session = crypto.randomUUID();
	const history = [];
	const watchers = [];
	let revision = 0;

	function watch(root, prefix, recursive = true) {
		if (!fs.existsSync(root) || fs.lstatSync(root).isSymbolicLink()) return;
		const watcher = fs.watch(root, {recursive, persistent: false}, (_, name) => {
			if (!name) return;
			const parts = name.split(path.sep);
			if (parts.some(part => part.startsWith("."))) return;
			if (!recursive && (parts.length !== 1 || !name.endsWith(".html"))) return;
			if (!/\.(css|js|html|json|png|jpe?g|svg|webp|gif|avif|ico|woff2?|ttf|otf)$/i.test(name)) return;
			history.push(prefix + parts.join("/"));
			if (history.length > 256) history.shift();
			revision++;
		});
		watcher.on("error", error => console.warn("Live Reload:", error.message));
		watchers.push(watcher);
	}

	server.once("listening", () => {
		watch(website, "/", false);
		for (const dir of ["Assets/js", "Assets/css", "Assets/images", "DB", "Page", "GoldSaucer"]) {
			watch(path.join(website, dir), "/" + dir + "/");
		}
		watch(tools, "/DEVTools/");
		if (cdn) watch(path.join(cdn, "data"), "/CDN/data/");
	});
	server.once("close", () => watchers.forEach(watcher => watcher.close()));

	function cursor() {
		return session + ":" + revision;
	}
	return {
		changes(req, res) {
			const since = new URL(req.url, "http://localhost").searchParams.get("since") || "";
			const [id, value] = since.split(":");
			const count = revision - Number(value);
			const reset = id !== session || !Number.isInteger(count) || count < 0 || count > history.length;
			const files = reset || count === 0 ? [] : [...new Set(history.slice(-count))];
			res.setHeader("Content-Type", "application/json");
			res.end(JSON.stringify({cursor: cursor(), reset, files}));
		},
		inject(html, url) {
			const tag = '<script defer src="/DEVTools/Shared/live-reload.js" data-since="' + cursor() +
				'" data-page="' + encodeURIComponent(url) + '"></script>';
			return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tag + "</body>") : html + tag;
		},
	};
}

module.exports = {liveReload, openBrowser};
