<script lang="ts">
	import {
		type EditorSlug,
		getSavedEditorUrl,
		resolveEditorBaseUrl,
		setSavedEditorUrl	} from './editor-urls';
	import { CheckCircle2, RefreshCw, Server, X } from '@lucide/svelte';
	import { modelsStore } from '$lib/stores/models.svelte';
	import { serverStore } from '$lib/stores/server.svelte';
	import { API_ORIGIN_STORAGE_KEY } from '$lib/utils/api-origin';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let apiOrigin = $state('http://127.0.0.1:5174');
	let docsUrl = $state('');
	let sheetsUrl = $state('');
	let slidesUrl = $state('');
	let workspaceUrl = $state('');
	let status = $state<Record<string, unknown> | null>(null);
	let statusError = $state('');
	let checking = $state(false);
	let savedMsg = $state('');

	$effect(() => {
		if (!open) return;

		try {
			apiOrigin =
				localStorage.getItem(API_ORIGIN_STORAGE_KEY) ||
				(window.location.protocol === 'https:' ? 'http://127.0.0.1:5174' : window.location.origin);
		} catch {}
		docsUrl = getSavedEditorUrl('docs');
		sheetsUrl = getSavedEditorUrl('sheets');
		slidesUrl = getSavedEditorUrl('slides');
		workspaceUrl = getSavedEditorUrl('workspace');
		void checkBridge();
	});

	async function checkBridge() {
		checking = true;
		statusError = '';
		try {
			const base = apiOrigin.replace(/\/+$/, '');
			const isLoopback = /127\.0\.0\.1|localhost/.test(base);
			const init: RequestInit & { targetAddressSpace?: string } = isLoopback
				? { targetAddressSpace: 'loopback' }
				: {};
			const res = await fetch(`${base}/api/bridge/status`, init);

			if (!res.ok) throw new Error(`HTTP ${res.status}`);

			status = await res.json();
		} catch (e) {
			status = null;
			statusError = e instanceof Error ? e.message : String(e);
		} finally {
			checking = false;
		}
	}

	async function saveAll(e: Event) {
		e.preventDefault();
		try {
			const clean = apiOrigin.trim().replace(/\/+$/, '');

			if (clean) localStorage.setItem(API_ORIGIN_STORAGE_KEY, clean);
			else localStorage.removeItem(API_ORIGIN_STORAGE_KEY);
		} catch {}
		const pairs: [EditorSlug, string][] = [
			['docs', docsUrl],
			['sheets', sheetsUrl],
			['slides', slidesUrl],
			['workspace', workspaceUrl]
		];

		for (const [slug, val] of pairs) setSavedEditorUrl(slug, val);
		await checkBridge();
		await serverStore.fetch();
		await modelsStore.fetch(true).catch(() => {});
		savedMsg = 'Configuração guardada e ligação testada!';
		setTimeout(() => (savedMsg = ''), 4000);
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-[9999] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
		onclick={() => (open = false)}
	>
		<div
			class="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-violet-400/25 bg-popover shadow-2xl"
			role="dialog"
			aria-label="Ponte Local e Editores GitHub"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
		>
			<header class="flex items-center justify-between border-b border-border px-6 py-4">
				<div class="flex items-center gap-2.5">
					<Server class="size-5 text-violet-400" />
					<div>
						<h2 class="text-base font-semibold">Ponte Local, OpenCode &amp; Editores Separados</h2>
						<p class="text-xs text-muted-foreground">
							Liga este site (mesmo no GitHub Pages) à ponte local e aos editores Office separados.
						</p>
					</div>
				</div>
				<button
					class="grid size-11 shrink-0 place-items-center rounded-full border border-border/60 hover:bg-accent"
					onclick={() => (open = false)}
					aria-label="Fechar"
				>
					<X class="size-5" />
				</button>
			</header>

			<form class="flex-1 space-y-4 overflow-y-auto p-6" onsubmit={saveAll}>
				<div class="rounded-2xl border border-border bg-muted/20 p-4 space-y-2">
					<div class="flex items-center justify-between">
						<span class="text-sm font-medium">Estado da Ponte</span>
						<button
							type="button"
							onclick={checkBridge}
							class="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-accent"
						>
							<RefreshCw class="size-3.5 {checking ? 'animate-spin' : ''}" /> Testar
						</button>
					</div>
					{#if status}
						<div class="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
							<p class="flex items-center gap-1.5 text-emerald-400">
								<CheckCircle2 class="size-3.5" /> Cloud AreaWay: {(status.cloud as string[])
									?.length ?? 0} modelos
							</p>
							<p>OpenCode: {(status.opencode as { count?: number })?.count ?? 0} modelos</p>
							<p>
								Ollama: {(status.ollama as { ok?: boolean; count?: number })?.ok
									? `${(status.ollama as { count?: number }).count} modelos`
									: 'Offline (opcional)'}
							</p>
							<p>GGUF: {(status.gguf as { models?: string[] })?.models?.length ?? 0} ficheiros</p>
						</div>
					{:else if statusError}
						<p class="text-xs text-destructive">
							Sem ligação à ponte ({statusError}). Executa `node server.mjs`.
						</p>
					{/if}
				</div>

				<label class="block space-y-1 text-xs">
					<span class="font-medium">URL da Ponte Local (API Origin)</span>
					<input
						class="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-violet-400"
						placeholder="http://127.0.0.1:5174"
						bind:value={apiOrigin}
					/>
				</label>

				<div class="space-y-2.5 border-t border-border pt-3">
					<p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						URLs dos Editores Office Separados (GitHub Pages ou Local)
					</p>
					<label class="block space-y-1 text-xs">
						<span class="text-muted-foreground"
							>Workspace (por omissão: {resolveEditorBaseUrl('workspace')})</span
						>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
							placeholder="https://devilwolfpt.github.io/Neuria-Office/workspace/"
							bind:value={workspaceUrl}
						/>
					</label>
					<label class="block space-y-1 text-xs">
						<span class="text-muted-foreground"
							>Docs / Word (por omissão: {resolveEditorBaseUrl('docs')})</span
						>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
							placeholder="https://devilwolfpt.github.io/Neuria-Office/docs/"
							bind:value={docsUrl}
						/>
					</label>
					<label class="block space-y-1 text-xs">
						<span class="text-muted-foreground"
							>Sheets / Excel (por omissão: {resolveEditorBaseUrl('sheets')})</span
						>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
							placeholder="https://devilwolfpt.github.io/Neuria-Office/sheets/"
							bind:value={sheetsUrl}
						/>
					</label>
					<label class="block space-y-1 text-xs">
						<span class="text-muted-foreground"
							>Slides / PowerPoint (por omissão: {resolveEditorBaseUrl('slides')})</span
						>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
							placeholder="https://devilwolfpt.github.io/Neuria-Office/slides/"
							bind:value={slidesUrl}
						/>
					</label>
				</div>

				{#if savedMsg}<p class="text-xs text-emerald-400">{savedMsg}</p>{/if}

				<div class="flex justify-end pt-2">
					<button
						type="submit"
						class="rounded-xl bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
					>
						Guardar Configurações
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
