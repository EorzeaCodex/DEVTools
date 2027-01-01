(() => {
	const {page, since} = document.currentScript.dataset;
	let cursor = since;
	const resources = new Set([decodeURIComponent(page)]);
	function remember(address) {
		const url = new URL(address, location.href);
		if (url.origin === location.origin) {
			const path = decodeURIComponent(url.pathname);
			if (/\.(css|js|json)$/i.test(path) && !path.startsWith("/DEVTools/")) resources.add(path);
		}
	}
	// Учитываем только загруженные на этой странице стили, модули и базы.
	for (const script of document.scripts) if (script.src) remember(script.src);
	const observer = new PerformanceObserver(list => {
		for (const entry of list.getEntries()) remember(entry.name);
	});
	observer.observe({type: "resource", buffered: true});

	let reloading = false;
	function reloadPage(reason, manual = false) {
		if (reloading) return;
		const preloader = document.getElementById("page-preloader");
		const loading = document.readyState === "interactive" || document.readyState === "loading" ||
			(preloader && !preloader.classList.contains("done"));
		const recentReload = window.performance?.getEntriesByType("navigation")[0]?.type === "reload" &&
			window.performance.now() < 3000;
		// Не сбрасываем запрос и не запускаем цепочку перезагрузок при старте.
		const popup = document.getElementById("searchPopup");
		const search = document.getElementById("search");
		const panel = document.getElementById("guide-search-panel");
		const dialogOpen = popup && (popup.open ?? popup.style.display !== "none");
		const searching = dialogOpen || (panel && !panel.hidden) || (search?.classList.contains("search-input") && search.value);
		if (manual || (!loading && !recentReload && !searching)) {
			reloading = true;
			location.reload();
			return;
		}
		if (document.getElementById("reload-notice")) return;
		const notice = document.createElement("button");
		notice.id = "reload-notice";
		notice.type = "button";
		notice.title = reason;
		notice.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:9999;max-width:90vw;background:#302c4b;border-color:#b6adff;color:white";
		notice.textContent = "Файлы изменились · Обновить страницу";
		notice.onclick = () => reloadPage(reason, true);
		document.body.append(notice);
	}

	const replacements = new WeakMap();
	function update({reset, files}) {
		// После переподключения с устаревшим курсором начинаем с текущей версии.
		if (reset || reloading) return;
		const relevant = files.filter(file => resources.has(file));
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

	function disconnect() {
		stream?.close();
		stream = null;
	}

	function connect() {
		if (document.hidden || stream || document.getElementById("devtools-dock")?.hasAttribute("data-paused")) return;
		const source = new EventSource("/__dev/changes?since=" + encodeURIComponent(cursor));
		stream = source;
		source.onmessage = event => {
			if (source !== stream || reloading) return;
			try {
				const changes = JSON.parse(event.data);
				if (!changes.cursor || changes.cursor === cursor) return;
				cursor = changes.cursor;
				update(changes);
			} catch (error) {
				console.warn("Live Reload:", error);
			}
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
