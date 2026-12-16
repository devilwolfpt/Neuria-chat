<script lang="ts">
	import {
		AlertTriangle,
		Download,
		ExternalLink,
		Loader2,
		RefreshCw,
		Settings2
	} from '@lucide/svelte';
	import * as Alert from '$lib/components/ui/alert';
	import { ICON_CLASS_DEFAULT } from '$lib/constants/css-classes';
	import DialogNeuriaBridgeDownload from '$lib/neuria/DialogNeuriaBridgeDownload.svelte';
	import { neuriaUi } from '$lib/neuria/ui.svelte';
	import { modelsStore } from '$lib/stores/models.svelte';
	import { serverError, serverLoading, serverStatus, serverStore } from '$lib/stores/server.svelte';
	import { API_ORIGIN_QUERY_PARAM, API_ORIGIN_STORAGE_KEY } from '$lib/utils/api-origin';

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
	let isLoadingModel = $derived(serverStatus() === 503);
	let currentOrigin = $derived(resolveBridgeOrigin());
	let isRemoteHttps = $derived(
		typeof window !== 'undefined' && window.location.protocol === 'https:'
	);
	let bridgeDownloadOpen = $state(false);

	async function connectBridge() {
		try {
			const origin = resolveBridgeOrigin();
			if (origin) {
				const isLoopback = /127\.0\.0\.1|localhost/.test(origin);
				const init: RequestInit & { targetAddressSpace?: string } = isLoopback
					? { targetAddressSpace: 'loopback' }
					: {};
				await fetch(`${origin}/health`, init).catch(() => {});
			}
		} catch {}
		await serverStore.fetch();
		await modelsStore.fetch(true).catch(() => {});
	}
</script>

{#if hasError}
	<div class="pointer-events-auto mx-auto mb-4 max-w-[48rem] px-1">
		<Alert.Root variant={isLoadingModel ? 'default' : 'destructive'}>
			{#if isLoadingModel}
				<Loader2 class="{ICON_CLASS_DEFAULT} animate-spin" />
			{:else}
				<AlertTriangle class={ICON_CLASS_DEFAULT} />
			{/if}

			<Alert.Title class="flex flex-wrap items-center justify-between gap-2">
				<span>{isLoadingModel ? 'A carregar modelo…' : 'Ponte Neuria não ligada'}</span>

				{#if !isLoadingModel}
					<div class="flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							onclick={() => (bridgeDownloadOpen = true)}
							class="flex items-center gap-1.5 rounded-lg border border-current/25 px-2.5 py-1 text-xs font-medium hover:bg-destructive/15"
						>
							<Download class="h-3 w-3" />
							Descarregar Ponte
						</button>
						<button
							onclick={connectBridge}
							disabled={serverLoading()}
							class="flex items-center gap-1.5 rounded-lg bg-destructive/20 px-2.5 py-1 text-xs font-medium hover:bg-destructive/30 disabled:opacity-50"
						>
							<RefreshCw class="h-3 w-3 {serverLoading() ? 'animate-spin' : ''}" />
							{serverLoading() ? 'A ligar...' : 'Permitir & Ligar Ponte'}
						</button>
						<button
							onclick={() => (neuriaUi.bridgeSettingsOpen = true)}
							class="flex items-center gap-1 rounded-lg border border-current/25 px-2.5 py-1 text-xs font-medium hover:bg-destructive/15"
						>
							<Settings2 class="h-3 w-3" />
							Configurar Ponte
						</button>
						{#if isRemoteHttps}
							<a
								href="{currentOrigin}/"
								target="_blank"
								rel="noopener"
								class="flex items-center gap-1 rounded-lg border border-current/25 px-2.5 py-1 text-xs font-medium hover:bg-destructive/15"
							>
								<ExternalLink class="h-3 w-3" />
								Abrir Local
							</a>
						{/if}
					</div>
				{/if}
			</Alert.Title>

			{#if !isLoadingModel}
				<Alert.Description class="mt-1.5 space-y-1 text-xs leading-relaxed">
					<p>
						Não foi possível contactar a ponte de IA em <code>{currentOrigin}</code>
						({serverError()}).
					</p>
					<p class="opacity-90">
						O Copilot online continua disponível sem a ponte. Para usar outros modelos Cloud
						scraping, OpenCode, Ollama ou GGUF, descarrega e abre o <strong
							>Neuria-Bridge.exe</strong
						>. Quando a janela indicar que está ativa, clica em
						<strong>Permitir &amp; Ligar Ponte</strong>.
						<br />
						Se o navegador pedir autorização de rede local, permite-a.
					</p>
				</Alert.Description>
			{/if}
		</Alert.Root>
	</div>
{/if}

<DialogNeuriaBridgeDownload bind:open={bridgeDownloadOpen} />
