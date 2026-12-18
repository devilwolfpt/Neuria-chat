<script lang="ts">
	import { Download, X } from '@lucide/svelte';
	import DialogNeuriaBridgeDownload from '$lib/neuria/DialogNeuriaBridgeDownload.svelte';
	import { modelsStore } from '$lib/stores/models.svelte';
	import { serverError, serverStore } from '$lib/stores/server.svelte';
	import { API_ORIGIN_QUERY_PARAM, API_ORIGIN_STORAGE_KEY } from '$lib/utils/api-origin';
	import { onDestroy, onMount } from 'svelte';

	function resolveBridgeOrigin(): string {
		if (typeof window === 'undefined') return 'http://127.0.0.1:5174';

		try {
			const params = new URLSearchParams(window.location.search);
			const fromQuery = params.get(API_ORIGIN_QUERY_PARAM)?.trim();

			if (fromQuery) return fromQuery.replace(/\/+$/, '');

			const fromStorage = localStorage.getItem(API_ORIGIN_STORAGE_KEY)?.trim();

			if (fromStorage) return fromStorage.replace(/\/+$/, '');
		} catch {}

		if (window.location.protocol === 'https:') return 'http://127.0.0.1:5174';

		return window.location.origin;
	}

	let hasError = $derived(!!serverError());
	let currentOrigin = $derived(resolveBridgeOrigin());
	let bridgeDownloadOpen = $state(false);
	let detailsOpen = $state(false);
	let polling = $state(false);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	async function pollBridge() {
		if (polling) return;

		polling = true;
		try {
			const origin = resolveBridgeOrigin();

			if (origin) {
				const isLoopback = /127\.0\.0\.1|localhost/.test(origin);
				const init: RequestInit & { targetAddressSpace?: string } = isLoopback
					? { targetAddressSpace: 'loopback' }
					: {};
				const response = await fetch(`${origin}/health`, init).catch(() => null);

				if (!response?.ok) throw new Error(`Ponte indisponível em ${origin}`);
			}

			await serverStore.fetch({ background: true });

			if (!serverError()) await modelsStore.fetch(true).catch(() => {});
		} catch (error) {
			console.warn('[bridge] Health check failed:', error);
		} finally {
			polling = false;
		}
	}

	onMount(() => {
		void pollBridge();
		pollTimer = setInterval(() => void pollBridge(), 5000);
	});

	onDestroy(() => {
		if (pollTimer) clearInterval(pollTimer);

		pollTimer = null;
	});
</script>

{#if hasError}
	<div
		class="pointer-events-auto mx-auto mb-2 w-[calc(100%-0.5rem)] max-w-[23rem] px-1 md:mx-0 md:ml-auto md:mr-14"
	>
		<section
			class="neuria-bridge-card relative overflow-hidden rounded-2xl border border-violet-400/20 px-3 py-2.5 shadow-[0_10px_36px_rgba(76,29,149,0.18)] backdrop-blur-xl"
			aria-label="Estado da Ponte Neuria"
		>
			<div
				class="pointer-events-none absolute -right-10 -top-12 size-28 rounded-full bg-violet-500/12 blur-2xl"
			></div>
			<div class="relative flex items-center gap-3">
				<div class="min-w-0 flex-1">
					<h2 class="text-sm font-semibold text-white">Queres mais IA?</h2>
					<p class="mt-0.5 text-[11px] leading-4 text-zinc-300">
						O Copilot está disponível. A ponte adiciona mais modelos.
					</p>
				</div>
				<button
					type="button"
					onclick={() => (bridgeDownloadOpen = true)}
					class="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500"
				>
					<Download class="size-4" />
					Descarregar Ponte
				</button>
			</div>
			<button
				type="button"
				class="relative mt-1 min-h-8 text-left text-[11px] font-medium text-violet-200 underline decoration-violet-300/30 underline-offset-4 hover:text-violet-100"
				onclick={() => (detailsOpen = true)}
			>
				Ver mais informações
			</button>
		</section>
	</div>
{/if}

{#if detailsOpen}
	<div
		class="fixed inset-0 z-[100000] grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-md"
		role="presentation"
		onclick={() => (detailsOpen = false)}
		onkeydown={(event) => event.key === 'Escape' && (detailsOpen = false)}
	>
		<div
			class="relative my-auto max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-violet-400/20 bg-zinc-950 p-4 shadow-[0_24px_100px_rgba(124,58,237,0.28)]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="bridge-details-title"
			tabindex="-1"
			onclick={(event) => event.stopPropagation()}
			onkeydown={(event) => event.stopPropagation()}
		>
			<div class="flex items-start justify-between gap-3">
				<div>
					<p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-violet-300">
						Ponte Neuria
					</p>
					<h2 id="bridge-details-title" class="mt-1 text-lg font-semibold text-white">
						Mais modelos locais
					</h2>
				</div>
				<button
					type="button"
					class="grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
					aria-label="Fechar"
					onclick={() => (detailsOpen = false)}
				>
					<X class="size-5" />
				</button>
			</div>
			<div class="mt-4 space-y-3 text-sm leading-relaxed text-zinc-300">
				<p>
					A ponte permite usar outros modelos Cloud, OpenCode, Ollama e GGUF. O Copilot continua a
					funcionar sem ela.
				</p>
				<p class="break-words rounded-xl border border-white/8 bg-black/20 p-3 text-xs">
					<span class="text-zinc-500">currentOrigin:</span> <code>{currentOrigin}</code>
				</p>
				<p class="break-words rounded-xl border border-white/8 bg-black/20 p-3 text-xs">
					<span class="text-zinc-500">serverError():</span> <code>{serverError()}</code>
				</p>
			</div>
		</div>
	</div>
{/if}

<DialogNeuriaBridgeDownload bind:open={bridgeDownloadOpen} />
