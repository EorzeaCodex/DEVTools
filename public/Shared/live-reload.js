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

	function reloadPage() {
		if (window.dispatchEvent(new Event("devtools:before-reload", {cancelable: true}))) {
			location.reload();
			return;
		}
		if (document.getElementById("reload-notice")) return;
		const notice = document.createElement("button");
		notice.id = "reload-notice";
		notice.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:9999;max-width:90vw;background:#302c4b;border-color:#b6adff;color:white";
		notice.textContent = "Файлы изменились · Обновить после сохранения";
		notice.onclick = reloadPage;
		document.body.append(notice);
	}

	async function update({reset, files}) {
		if (reset) return reloadPage();
		const relevant = files.filter(file => resources.has(file));
		// После собственного сохранения оставляем выбранный блок и историю отмены.
		const current = window.isCurrentArticle || window.isCurrentSkillFile || window.isCurrentCombo;
		if (current && relevant.length === 1 && /^\/(?:DB\/(Combo|Skills)|GoldSaucer)\//.test(relevant[0])) {
			const response = await fetch(relevant[0], {method: "HEAD"});
			if (response.ok && current(relevant[0], response.headers.get("ETag"))) return;
		}
		if (relevant.some(file => !file.endsWith(".css"))) return reloadPage();
		for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
			const url = new URL(link.href);
			if (url.origin !== location.origin || !files.includes(decodeURIComponent(url.pathname))) continue;
			const fresh = link.cloneNode();
			url.searchParams.set("_reload", Date.now());
			fresh.href = url.href;
			fresh.onload = () => link.remove();
			fresh.onerror = () => fresh.remove();
			link.after(fresh);
		}
	}

	async function poll() {
		let delay = 800;
		try {
			const response = await fetch("/__dev/changes?since=" + encodeURIComponent(cursor), {cache: "no-store"});
			if (!response.ok) return;
			const changes = await response.json();
			cursor = changes.cursor;
			if (changes.reset || changes.files.length) await update(changes);
		} catch {
			// Сервер может быть остановлен на время смены конфигурации.
			delay = 2500;
		} finally {
			setTimeout(poll, delay);
		}
	}
	setTimeout(poll, 800);
})();
