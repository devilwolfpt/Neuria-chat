import { base } from '$app/paths';

export interface GgufModel {
	id: string;
	path: string;
	size: number;
	managed: boolean;
}
export interface GgufStatus {
	engine: boolean;
	error: string;
	loaded: string;
	models: GgufModel[];
}

async function call<T>(route: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${base}/officify/gguf${route}`, init);
	const body = await res.json().catch(() => ({}));

	if (!res.ok) throw new Error(body?.error?.message ?? `Erro ${res.status}`);

	return body as T;
}
const post = (route: string, data?: unknown): RequestInit => ({
	body: JSON.stringify(data ?? {}),
	headers: { 'Content-Type': 'application/json' },
	method: 'POST'
});

export const ggufStatus = () => call<GgufStatus>('');
/** Opens the system file dialog on the computer running the server. Returns the new model id ('' if cancelled). */
export const ggufBrowse = () => call<{ id: string }>('/browse', post());
export const ggufInstall = () => call<unknown>('/install', post());
export const ggufAdd = (path: string) => call<{ id: string }>('/add', post({ path }));
export const ggufRemove = (id: string) => call<unknown>('/remove', post({ id }));
export const formatSize = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
