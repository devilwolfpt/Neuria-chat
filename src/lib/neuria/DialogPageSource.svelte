<script lang="ts">
	import { formatBytes, pageSourceStore } from './page-source.svelte';
	import { FileCode2, Globe, Trash2, Upload, X } from '@lucide/svelte';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let urlInput = $state('');
	let titleInput = $state('');
	let htmlInput = $state('');
	let fileInput: HTMLInputElement | undefined = $state();

	$effect(() => {
		if (open && pageSourceStore.pending) {
			urlInput = pageSourceStore.pending.url;
			titleInput = pageSourceStore.pending.title;
			htmlInput = pageSourceStore.pending.html;
		}
	});

	function attachPage(e: Event) {
		e.preventDefault();

		if (!htmlInput.trim()) return;

		pageSourceStore.setPage({
			html: htmlInput,
			mode: pageSourceStore.pending?.mode ?? 'smart',
			title: titleInput,
			url: urlInput
		});
		open = false;
	}

	async function onFilePicked(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];

		if (!f) return;

		htmlInput = await f.text();

		if (!titleInput) titleInput = f.name;
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-[9999] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
		onclick={() => (open = false)}
	>
		<div
			class="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-cyan-400/25 bg-popover shadow-2xl"
			role="dialog"
			aria-label="Código-fonte da página do browser"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
		>
			<header class="flex items-center justify-between border-b border-border px-6 py-4">
				<div class="flex items-center gap-2.5">
					<Globe class="size-5 text-cyan-400" />
					<div>
						<h2 class="text-base font-semibold">Código-fonte da Página Web</h2>
						<p class="text-xs text-muted-foreground">
							Recebe páginas inteiras do browser (via ponte automática, ficheiro .html ou colagem direta).
						</p>
					</div>
				</div>
				<button class="rounded-xl p-1.5 hover:bg-accent" onclick={() => (open = false)} aria-label="Fechar">
					<X class="size-4" />
				</button>
			</header>

			<form class="flex-1 space-y-3 overflow-y-auto p-6" onsubmit={attachPage}>
				<div class="grid gap-3 sm:grid-cols-2">
					<label class="space-y-1 text-xs">
						<span class="text-muted-foreground">URL da página</span>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
							placeholder="https://exemplo.com/artigo"
							bind:value={urlInput}
						/>
					</label>
					<label class="space-y-1 text-xs">
						<span class="text-muted-foreground">Título</span>
						<input
							class="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-cyan-400"
							placeholder="Título da página"
							bind:value={titleInput}
						/>
					</label>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<input
							bind:this={fileInput}
							type="file"
							accept=".html,.htm,.xhtml,.txt"
							class="hidden"
							onchange={onFilePicked}
						/>
						<button
							type="button"
							class="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs hover:bg-accent"
							onclick={() => fileInput?.click()}
						>
							<Upload class="size-3.5" /> Carregar .html
						</button>
						{#if htmlInput}
							<span class="text-xs text-muted-foreground">
								Tamanho: {formatBytes(new Blob([htmlInput]).size)}
							</span>
						{/if}
					</div>

					<div class="flex items-center gap-1 rounded-xl border border-border p-1 text-xs">
						<button
							type="button"
							class="rounded-lg px-2.5 py-1 {(pageSourceStore.pending?.mode ?? 'smart') === 'smart'
								? 'bg-cyan-500 text-white'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => pageSourceStore.setMode('smart')}
						>
							Inteligente (DOM + HTML)
						</button>
						<button
							type="button"
							class="rounded-lg px-2.5 py-1 {pageSourceStore.pending?.mode === 'raw'
								? 'bg-cyan-500 text-white'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => pageSourceStore.setMode('raw')}
						>
							HTML Completo
						</button>
					</div>
				</div>

				<textarea
					class="h-56 w-full rounded-2xl border border-border bg-background p-3 font-mono text-xs outline-none focus:border-cyan-400"
					placeholder="<!doctype html><html>...</html> — Cola aqui o código-fonte completo ou envia-o a partir do browser..."
					bind:value={htmlInput}
				></textarea>

				<div class="flex items-center justify-between pt-2">
					{#if pageSourceStore.pending}
						<button
							type="button"
							class="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs text-destructive hover:bg-destructive/10"
							onclick={() => {
								pageSourceStore.clear();
								htmlInput = '';
								urlInput = '';
								titleInput = '';
								open = false;
							}}
						>
							<Trash2 class="size-3.5" /> Remover página anexada
						</button>
					{:else}
						<span></span>
					{/if}
					<button
						type="submit"
						disabled={!htmlInput.trim()}
						class="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-400 disabled:opacity-40"
					>
						<FileCode2 class="size-4" /> Anexar Página ao Chat
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
