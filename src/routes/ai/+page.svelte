<script lang="ts">
	import { RefreshCw } from '@lucide/svelte';
	import { listModels } from '$lib/officify/ai';
	import { formatSize, ggufAdd, ggufBrowse, ggufRemove, ggufStatus, type GgufStatus } from '$lib/officify/gguf';
	import Segmented from '$lib/officify/Segmented.svelte';
	import SettingsCard from '$lib/officify/SettingsCard.svelte';
	import { prefs, TONES, type Tone } from '$lib/officify/prefs.svelte';
	import { onMount } from 'svelte';

	let models = $state<string[]>([]);
	let status = $state<'loading' | 'ok' | 'error'>('loading');
	let error = $state('');

	let gguf = $state<GgufStatus | null>(null);
	let busy = $state(false);
	let manualPath = $state('');
	let ggufError = $state('');

	async function refreshGguf() {
		try {
			gguf = await ggufStatus();
		} catch {
			gguf = null;
		}
	}
	async function run(action: () => Promise<unknown>) {
		busy = true;
		ggufError = '';
		try {
			await action();
			manualPath = '';
			await Promise.all([refreshGguf(), check()]);
		} catch (e) {
			ggufError = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	async function check() {
		status = 'loading';
		try {
			models = await listModels();
			status = models.length ? 'ok' : 'error';
			error = models.length ? '' : 'Ainda não tens modelos. Escolhe um ficheiro .gguf abaixo (ou instala o Ollama).';
			if (models.length && !models.includes(prefs.ai.model)) prefs.ai.model = models[0];
		} catch (e) {
			status = 'error';
			error = 'Não foi possível ligar ao servidor do Officify. Confirma que o servidor-ollama.mjs está a correr.';
		}
	}
	onMount(() => {
		check();
		refreshGguf();
	});

	const feel = $derived(prefs.ai.temperature < 0.4 ? 'Preciso' : prefs.ai.temperature < 0.9 ? 'Equilibrado' : 'Criativo');
</script>

<svelte:head><title>Assistente nos ficheiros · Officify</title></svelte:head>

<main class="mx-auto w-full max-w-2xl space-y-5 px-6 pt-14 pb-24">
	<header class="mb-8">
		<h1 class="text-4xl font-semibold tracking-tight">Assistente nos ficheiros</h1>
		<p class="mt-2 text-muted-foreground">Como o assistente trabalha nos teus documentos, folhas e apresentações.</p>
	</header>

	<SettingsCard title="Estado dos modelos">
		<div class="flex items-center justify-between gap-4">
			<div class="flex items-center gap-3">
				<span class="size-2.5 rounded-full {status === 'ok' ? 'bg-green-500' : status === 'loading' ? 'animate-pulse bg-yellow-500' : 'bg-red-500'}"></span>
				<span class="text-sm">
					{status === 'ok' ? `${models.length} ${models.length === 1 ? 'modelo disponível' : 'modelos disponíveis'}` : status === 'loading' ? 'A verificar…' : 'Sem modelos'}
				</span>
			</div>
			<button class="flex items-center gap-2 rounded-xl border border-border px-3 py-1.5 text-sm hover:bg-accent" onclick={check}>
				<RefreshCw class="size-4" />Verificar
			</button>
		</div>
		{#if error}<p class="mt-3 text-sm text-muted-foreground">{error}</p>{/if}
	</SettingsCard>

	<SettingsCard title="Modelos GGUF" description="Usa um modelo .gguf diretamente do teu computador, sem Ollama. O ficheiro não sai da tua máquina.">
		{#if gguf && !gguf.engine}
			<div class="mb-4 rounded-xl border border-border bg-background/60 p-4 text-sm">
				<p class="font-medium">Falta instalar o motor GGUF (só uma vez)</p>
				<p class="mt-1 text-muted-foreground">Na pasta do projeto, corre este comando e reinicia o servidor:</p>
				<code class="mt-2 block rounded-lg bg-muted px-3 py-2">npm install node-llama-cpp</code>
				<p class="mt-2 text-muted-foreground">No Windows podes também abrir <code>scripts\windows\instalar-motor-gguf.bat</code>.</p>
			</div>
		{/if}

		<div class="flex flex-wrap gap-2">
			<button class="rounded-xl bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50" disabled={busy || !gguf} onclick={() => run(ggufBrowse)}>Escolher ficheiro .gguf…</button>
		</div>
		<form class="mt-3 flex gap-2" onsubmit={(e) => (e.preventDefault(), manualPath.trim() && run(() => ggufAdd(manualPath.trim())))}>
			<input class="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder="ou cola o caminho, ex.: C:\Modelos\llama-3.2-3b-q4.gguf" aria-label="Caminho do ficheiro GGUF" bind:value={manualPath} />
			<button class="rounded-xl border border-border px-4 py-2 text-sm hover:bg-accent disabled:opacity-50" disabled={busy || !manualPath.trim()}>Adicionar</button>
		</form>
		{#if ggufError}<p class="mt-3 text-sm text-destructive">{ggufError}</p>{/if}

		{#if gguf?.models.length}
			<ul class="mt-5 divide-y divide-border rounded-xl border border-border">
				{#each gguf.models as m (m.id)}
					<li class="flex items-center gap-3 px-4 py-3">
						<div class="min-w-0 flex-1">
							<p class="truncate font-medium">{m.id}</p>
							<p class="truncate text-xs text-muted-foreground">{formatSize(m.size)} · {m.path}</p>
						</div>
						{#if gguf.loaded === m.id}<span class="rounded-full bg-green-500/15 px-2 py-0.5 text-xs text-green-500">Em memória</span>{/if}
						{#if m.managed}
							<button class="text-sm text-muted-foreground hover:text-destructive" disabled={busy} onclick={() => run(() => ggufRemove(m.id))}>Remover</button>
						{:else}
							<span class="text-xs text-muted-foreground">pasta modelos</span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
		<p class="mt-4 text-sm text-muted-foreground">Dica: os ficheiros .gguf que colocares na pasta <code>modelos</code> do projeto aparecem automaticamente. “Remover” só tira o modelo da lista, não apaga o ficheiro.</p>
	</SettingsCard>

	<SettingsCard title="Modelo predefinido" description="Usado nos painéis do assistente. Podes trocar de modelo a qualquer momento em cada ficheiro.">
		<select class="w-full rounded-xl border border-border bg-background px-3 py-2 disabled:opacity-50" aria-label="Modelo predefinido" disabled={!models.length} bind:value={prefs.ai.model}>
			{#each models as m (m)}<option value={m}>{m}</option>{/each}
			{#if !models.length}<option value="">Nenhum modelo disponível</option>{/if}
		</select>
	</SettingsCard>

	<SettingsCard title="Criatividade" description="Valores baixos dão respostas mais previsíveis; valores altos, mais variadas.">
		<div class="flex items-center gap-4">
			<input type="range" min="0" max="1.2" step="0.1" class="flex-1 accent-foreground" aria-label="Criatividade" bind:value={prefs.ai.temperature} />
			<span class="w-28 text-right text-sm tabular-nums">{prefs.ai.temperature.toFixed(1)} · {feel}</span>
		</div>
	</SettingsCard>

	<SettingsCard title="Tom de escrita">
		<Segmented
			label="Tom"
			bind:value={prefs.ai.tone}
			options={(Object.keys(TONES) as Tone[]).map((t) => ({ value: t, label: TONES[t].label }))}
		/>
	</SettingsCard>

	<SettingsCard title="Instruções personalizadas" description="O assistente segue estas instruções em todos os ficheiros.">
		<textarea
			class="h-28 w-full resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm"
			maxlength="1000"
			placeholder="Ex.: Escreve sempre em português de Portugal. Trata-me por tu."
			aria-label="Instruções personalizadas"
			bind:value={prefs.ai.instructions}
		></textarea>
	</SettingsCard>

	<p class="text-sm text-muted-foreground">
		Estas opções só afetam o assistente dentro dos ficheiros.
		<a href="#/settings/general" class="underline hover:text-foreground">Abrir as definições completas da IA</a>
	</p>
</main>
