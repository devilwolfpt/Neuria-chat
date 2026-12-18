export interface BrowserPageSource {
	id: string;
	url: string;
	title: string;
	html: string;
	textPreview: string;
	sizeBytes: number;
	capturedAt: number;
	mode: 'smart' | 'raw';
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;

	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;

	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractPagePreview(html: string, url = '', title = ''): { title: string; textPreview: string } {
	try {
		const doc = new DOMParser().parseFromString(html, 'text/html');
		const docTitle = title || doc.title?.trim() || url || 'Página web';

		doc.querySelectorAll('script, style, noscript, svg').forEach((el) => el.remove());
		const headings = Array.from(doc.querySelectorAll('h1, h2, h3'))
			.map((h) => h.textContent?.replace(/\s+/g, ' ').trim())
			.filter(Boolean)
			.slice(0, 20);
		const links = Array.from(doc.querySelectorAll('a[href]'))
			.map((a) => {
				const label = a.textContent?.replace(/\s+/g, ' ').trim();
				const href = a.getAttribute('href') || '';

				return label && href ? `- ${label}: ${href}` : '';
			})
			.filter(Boolean)
			.slice(0, 20);
		const bodyText = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 5000);
		const parts = [
			url ? `URL: ${url}` : '',
			`Título: ${docTitle}`,
			headings.length ? `Secções:\n${headings.map((h) => `• ${h}`).join('\n')}` : '',
			bodyText ? `Conteúdo principal:\n${bodyText}` : '',
			links.length ? `Ligações relevantes:\n${links.join('\n')}` : ''
		].filter(Boolean);

		return { textPreview: parts.join('\n\n'), title: docTitle };
	} catch {
		return {
			textPreview: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 5000),
			title: title || url || 'Página web'
		};
	}
}

export function formatPageSourceForModel(page: BrowserPageSource, maxChars = 11000): string {
	const header = `[CÓDIGO FONTE DA PÁGINA WEB DO BROWSER]\nURL: ${page.url || '(não especificado)'}\nTítulo: ${page.title}\nTamanho original: ${formatBytes(page.sizeBytes)}`;

	if (page.mode === 'raw' || page.html.length <= maxChars) {
		return `${header}\n\n\`\`\`html\n${page.html.slice(0, maxChars)}\n\`\`\``;
	}

	const htmlHead = page.html.slice(0, Math.floor(maxChars * 0.45));

	return `${header}\n\n${page.textPreview.slice(0, Math.floor(maxChars * 0.5))}\n\n--- EXCERTO DO HTML ORIGINAL ---\n\`\`\`html\n${htmlHead}\n\`\`\``;
}

class PageSourceStore {
	pending = $state<BrowserPageSource | null>(null);
	lastReceivedAt = $state(0);

	setPage(input: { url?: string; title?: string; html: string; mode?: 'smart' | 'raw' }): BrowserPageSource {
		const html = String(input.html || '');
		const { textPreview, title } = extractPagePreview(html, input.url, input.title);
		const page: BrowserPageSource = {
			capturedAt: Date.now(),
			html,
			id: `page-${Date.now()}`,
			mode: input.mode ?? 'smart',
			sizeBytes: new Blob([html]).size,
			textPreview,
			title,
			url: String(input.url || '').trim()
		};

		this.pending = page;
		this.lastReceivedAt = Date.now();

		return page;
	}

	setMode(mode: 'smart' | 'raw') {
		if (this.pending) {
			this.pending = { ...this.pending, mode };
		}
	}

	clear() {
		this.pending = null;
	}

	consume(): BrowserPageSource | null {
		const current = this.pending;

		this.pending = null;

		return current;
	}
}

export const pageSourceStore = new PageSourceStore();

export function installBrowserPageListener(onReceived?: (page: BrowserPageSource) => void): () => void {
	if (typeof window === 'undefined') return () => {};

	const accept = (data: unknown) => {
		if (!data || typeof data !== 'object') return;

		const msg = data as Record<string, unknown>;
		const type = String(msg.type || '');

		if (!['neuria:page-source', 'aw-page-source', 'browser:page-source'].includes(type)) return;

		const payload = (msg.payload && typeof msg.payload === 'object' ? msg.payload : msg) as Record<string, unknown>;
		const html = String(payload.html || payload.source || payload.content || '');

		if (!html.trim()) return;

		const page = pageSourceStore.setPage({
			html,
			title: String(payload.title || ''),
			url: String(payload.url || '')
		});

		onReceived?.(page);
	};
	const onMessage = (e: MessageEvent) => accept(e.data);

	window.addEventListener('message', onMessage);

	let bc: BroadcastChannel | null = null;

	if (typeof BroadcastChannel !== 'undefined') {
		bc = new BroadcastChannel('neuria-browser-bridge');
		bc.onmessage = (e) => accept(e.data);
	}

	// Check URL params/hash for direct page source injection
	try {
		const params = new URLSearchParams(window.location.search);
		const rawHtml = params.get('page_html');

		if (rawHtml) {
			const page = pageSourceStore.setPage({
				html: rawHtml,
				title: params.get('page_title') || '',
				url: params.get('page_url') || ''
			});

			onReceived?.(page);
		}
	} catch {}

	return () => {
		window.removeEventListener('message', onMessage);
		bc?.close();
	};
}
