import type { OfficeFile, OfficeKind } from '$lib/officify/db.svelte';

export type EditorSlug = 'docs' | 'sheets' | 'slides' | 'workspace';

const STORAGE_PREFIX = 'neuria-editor-url-';

export const KIND_TO_SLUG: Record<OfficeKind, EditorSlug> = {
	doc: 'docs',
	sheet: 'sheets',
	slides: 'slides'
};

export function getSavedEditorUrl(slug: EditorSlug): string {
	if (typeof localStorage === 'undefined') return '';

	try {
		return localStorage.getItem(STORAGE_PREFIX + slug) || '';
	} catch {
		return '';
	}
}

export function setSavedEditorUrl(slug: EditorSlug, url: string): void {
	if (typeof localStorage === 'undefined') return;

	try {
		const clean = url.trim();

		if (clean) localStorage.setItem(STORAGE_PREFIX + slug, clean);
		else localStorage.removeItem(STORAGE_PREFIX + slug);
	} catch {}
}

export function resolveEditorBaseUrl(slug: EditorSlug): string {
	const saved = getSavedEditorUrl(slug);

	if (saved) return saved.endsWith('/') ? saved : saved + '/';

	if (typeof window !== 'undefined') {
		const { hostname, origin, pathname } = window.location;

		// When running locally (any port on 127.0.0.1 or localhost, including Vite dev proxy and bridge)
		if (origin.includes('127.0.0.1') || origin.includes('localhost')) {
			return `${origin}/editors/${slug}/`;
		}

		// The chat and Office are deployed as separate repositories under the same GitHub Pages origin.
		if (hostname.endsWith('.github.io')) {
			return `${origin}/Neuria-Office/${slug}/`;
		}

		// Keep supporting custom deployments that host the editors as sibling repositories.
		const baseDir = pathname.replace(/\/[^/]*$/, '');

		if (baseDir && baseDir !== '/') {
			return `${origin}/officify-${slug}/`;
		}

		return `${origin}/editors/${slug}/`;
	}

	return `./editors/${slug}/`;
}

function encodeBase64Utf8(str: string): string {
	const bytes = new TextEncoder().encode(str);

	let bin = '';

	for (const b of bytes) bin += String.fromCharCode(b);

	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Opens the separated standalone Office editor in a NEW TAB and transfers the file
 * via IndexedDB (same-origin) + URL hash import + postMessage/BroadcastChannel handshake.
 */
export function openEditorInNewTab(slug: EditorSlug, file?: OfficeFile): void {
	const base = resolveEditorBaseUrl(slug);

	if (!file) {
		window.open(base, '_blank', 'noopener');

		return;
	}

	const serialized = JSON.stringify(file);
	const encoded = encodeBase64Utf8(serialized);
	// If payload fits comfortably in a URL hash, pass it directly for instant cross-origin opening
	const targetUrl = encoded.length < 14000 ? `${base}#import=${encoded}` : `${base}#/${file.id}`;
	const win = window.open(targetUrl, '_blank');

	// Also relay via postMessage & BroadcastChannel once the new tab signals officify:ready
	let bc: BroadcastChannel | null = null;

	if (typeof BroadcastChannel !== 'undefined') {
		bc = new BroadcastChannel('officify-bridge');
		bc.onmessage = (event) => {
			if (event.data?.type === 'officify:ready') {
				bc?.postMessage({ file, type: 'officify:open-file' });
			}
		};
	}

	const onMsg = (event: MessageEvent) => {
		if (event.data?.type === 'officify:ready') {
			try {
				win?.postMessage({ file, type: 'officify:open-file' }, '*');
			} catch {}
			window.removeEventListener('message', onMsg);
			bc?.close();
		}
	};

	window.addEventListener('message', onMsg);

	setTimeout(() => {
		window.removeEventListener('message', onMsg);
		bc?.close();
	}, 15000);
}
