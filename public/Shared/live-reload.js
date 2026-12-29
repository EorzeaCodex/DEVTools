(() => {
	const {page, since} = document.currentScript.dataset;
	let cursor = since;
	const resources = new Set([decodeURIComponent(page)]);
	function remember(address) {
		const url = new URL(address, location.href);
		if (url.origin === location.origin) {
			const path = decodeURIComponent(url.pathname);
			resources.add(path.replace(/^\/__dev\/gold\//, "/GoldSaucer/")
				.replace(/^\/(Page|GoldSaucer)\/[\w-]+$/, "$&.html"));
		}
	}
	// Включает динамические запросы CoreDB, импорты модулей и изображения.
	for (const script of document.scripts) if (script.src) remember(script.src);
	const observer = new PerformanceObserver(list => {
		for (const entry of list.getEntries()) remember(entry.name);
	});
	observer.observe({type: "resource", buffered: true});

	function reloadPage(reason, manual = false) {
		// В окне поиска новые иконки становятся отслеживаемыми прямо во время ввода.
		const popup = document.getElementById("searchPopup");
		const search = document.getElementById("search");
		const searching = (popup && popup.style.display !== "none") || (search?.classList.contains("search-input") && search.value);
		if ((manual || !searching) && window.dispatchEvent(new Event("devtools:before-reload", {cancelable: true}))) {
			location.reload();
			return;
		}
		if (document.getElementById("reload-notice")) return;
		const notice = document.createElement("button");
		notice.id = "reload-notice";
		notice.type = "button";
		notice.title = reason;
		notice.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:9999;max-width:90vw;background:#302c4b;border-color:#b6adff;color:white";
		notice.textContent = searching ? "Есть изменения · Обновить страницу" : "Файлы изменились · Обновить после сохранения";
		notice.onclick = () => reloadPage(reason, true);
		document.body.append(notice);
	}

	const replacements = new WeakMap();
	async function update({reset, files}) {
		if (reset) return reloadPage("Сервер перезапущен или пропущены изменения");
		const relevant = files.filter(file => resources.has(file));
		// После собственного сохранения оставляем выбранный блок и историю отмены.
		const current = window.isCurrentArticle || window.isCurrentSkillFile || window.isCurrentCombo;
		if (current && relevant.length === 1 && /^\/(?:DB\/(Combo|Skills)|GoldSaucer)\//.test(relevant[0])) {
			const response = await fetch(relevant[0], {method: "HEAD"});
			if (response.ok && current(relevant[0], response.headers.get("ETag"))) return;
		}
		if (relevant.some(file => !file.endsWith(".css"))) return reloadPage(relevant.join("\n"));
		for (const link of document.querySelectorAll('link[rel="stylesheet"]:not([data-live-pending])')) {
			const url = new URL(link.href);
			if (url.origin !== location.origin || !files.includes(decodeURIComponent(url.pathname))) continue;
			replacements.get(link)?.remove();
			const fresh = link.cloneNode();
			fresh.dataset.livePending = "";
			replacements.set(link, fresh);
			url.searchParams.set("_reload", Date.now());
			fresh.href = url.href;
			fresh.onload = () => {
				if (replacements.get(link) !== fresh) return;
				replacements.delete(link);
				delete fresh.dataset.livePending;
				link.remove();
			};
			fresh.onerror = () => {
				if (replacements.get(link) === fresh) replacements.delete(link);
				fresh.remove();
			};
			link.after(fresh);
		}
	}

	let stream;
	let pending = Promise.resolve();

	function disconnect() {
		stream?.close();
		stream = null;
	}

	function connect() {
		if (document.hidden || stream || document.getElementById("devtools-dock")?.hasAttribute("data-paused")) return;
		const source = new EventSource("/__dev/changes?since=" + encodeURIComponent(cursor));
		stream = source;
		source.onmessage = event => {
			if (source !== stream) return;
			const changes = JSON.parse(event.data);
			cursor = changes.cursor;
			pending = pending.then(() => update(changes)).catch(error => {
				console.warn("Live Reload:", error);
				reloadPage("Ошибка автообновления · " + error.message);
			});
		};
	}

	window.addEventListener("devtools:preview-reload", () => {
		disconnect();
		connect();
	});

	// Фоновые вкладки освобождают HTTP-соединения и догоняют изменения при возврате.
	document.addEventListener("visibilitychange", () => document.hidden ? disconnect() : connect());
	window.addEventListener("pagehide", disconnect);
	window.addEventListener("pageshow", connect);
	connect();
})();
