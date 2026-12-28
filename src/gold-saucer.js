"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");

const filename = /^[\w-]+\.html$/;
const portable = "C:\\SoftPortable\\Git\\cmd\\git.exe";

// Содержимое открытой рабочей папки всегда важнее сохранённого снимка Git.
function listArticles(root) {
	const dir = path.join(root, "GoldSaucer");
	const stat = fs.lstatSync(dir, {throwIfNoEntry: false});
	if (stat) {
		const files = stat.isDirectory() && !stat.isSymbolicLink()
			? fs.readdirSync(dir, {withFileTypes: true}).filter(item => item.isFile()).map(item => item.name)
			: [];
		return {files: files.filter(file => filename.test(file)).sort(), ref: null};
	}
	if (fs.existsSync(path.join(root, ".git"))) {
		for (const ref of ["refs/heads/GoldSaucer", "refs/remotes/origin/GoldSaucer"]) {
			try {
				const files = gitRead(root, "ls-tree", "--name-only", ref + ":GoldSaucer")
					.trim().split(/\r?\n/).filter(file => filename.test(file));
				if (files.length) return {files, ref};
			} catch {
				// Локальной ветки или Git может не быть. Импорт HTML доступен и без них.
			}
		}
	}
	return {files: [], ref: null};
}

function gitRead(root, ...args) {
	return execFileSync(fs.existsSync(portable) ? portable : "git", ["--no-pager", "--no-lazy-fetch", ...args], {
		cwd: root, encoding: "utf8", windowsHide: true, timeout: 5000, stdio: ["ignore", "pipe", "pipe"],
	});
}

function loadArticle(root, name, resolveFile) {
	const {files, ref} = listArticles(root);
	if (!files.includes(name)) throw Object.assign(Error("Статья не найдена"), {status: 404});
	const source = ref ? gitRead(root, "show", ref + ":GoldSaucer/" + name)
		: fs.readFileSync(resolveFile(root, ["GoldSaucer", name]), "utf8");
	return {source, ref};
}

module.exports = {listArticles, loadArticle};
