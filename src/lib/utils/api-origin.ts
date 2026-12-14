/**
 * Permite que a interface seja servida de um sítio (ex.: GitHub Pages) e fale
 * com a API (a ponte `servidor-ollama.mjs` ou um llama-server) noutra origem.
 *
 * A origem da API vem, por ordem de prioridade, de:
 *   1. `?api=http://127.0.0.1:5174` no URL (guardado em localStorage; `?api=` limpa)
 *   2. localStorage (`llama-ui-api-origin`)
 *   3. variável de build `VITE_API_ORIGIN`
 *
 * Sem origem configurada nada é alterado e os pedidos continuam relativos.
 */

export const API_ORIGIN_STORAGE_KEY = 'llama-ui-api-origin';
export const API_ORIGIN_QUERY_PARAM = 'api';

const API_PATH_PREFIXES = ['/v1', '/props', '/models', '/slots', '/tools', '/cors-proxy', '/api', '/officify'];

/** Devolve o URL reescrito para `apiOrigin`, ou `null` se o pedido não for da API. */
export function rewriteApiUrl(input: string, pageUrl: string, apiOrigin: string): string | null {
	if (!apiOrigin) return null;

	let resolved: URL;
	let page: URL;

	try {
		page = new URL(pageUrl);
		resolved = new URL(input, page);
	} catch {
		return null;
	}

	if (resolved.origin !== page.origin) return null;

	const appDir = page.pathname.slice(0, page.pathname.lastIndexOf('/') + 1);

	if (!resolved.pathname.startsWith(appDir)) return null;

	const apiPath = '/' + resolved.pathname.slice(appDir.length);
	const isApi = API_PATH_PREFIXES.some(
		(prefix) => apiPath === prefix || apiPath.startsWith(prefix + '/')
	);

	if (!isApi) return null;

	return apiOrigin.replace(/\/+$/, '') + apiPath + resolved.search;
}

function readConfiguredOrigin(): string {
	try {
		const params = new URLSearchParams(window.location.search);

		if (params.has(API_ORIGIN_QUERY_PARAM)) {
			const value = (params.get(API_ORIGIN_QUERY_PARAM) ?? '').trim();

			if (value) localStorage.setItem(API_ORIGIN_STORAGE_KEY, value);
			else localStorage.removeItem(API_ORIGIN_STORAGE_KEY);

			params.delete(API_ORIGIN_QUERY_PARAM);

			const query = params.toString();

			window.history.replaceState(
				null,
				'',
				window.location.pathname + (query ? `?${query}` : '') + window.location.hash
			);
		}

		return (
			localStorage.getItem(API_ORIGIN_STORAGE_KEY) ||
			import.meta.env.VITE_API_ORIGIN ||
			(window.location.protocol === 'https:' ? 'http://127.0.0.1:5174' : '')
		);
	} catch {
		return import.meta.env.VITE_API_ORIGIN || '';
	}
}

/** Instala um wrapper de `fetch` que redireciona os pedidos da API. Chamar uma vez no arranque. */
export function installApiOriginFetch(): void {
	if (typeof window === 'undefined') return;

	const apiOrigin = readConfiguredOrigin();

	if (!apiOrigin) return;

	const originalFetch = window.fetch.bind(window);

	window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
		if (typeof input === 'string' || input instanceof URL) {
			const rewritten = rewriteApiUrl(String(input), window.location.href, apiOrigin);

			if (rewritten) return originalFetch(rewritten, init);
		}

		return originalFetch(input, init);
	};
}
