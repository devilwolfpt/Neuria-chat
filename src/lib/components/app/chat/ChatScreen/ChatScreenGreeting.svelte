<script lang="ts">
	import { base } from '$app/paths';
	import { Globe, Sparkles, Cpu, Terminal } from '@lucide/svelte';
	import { skillsStore } from '$lib/neuria/skills.svelte';

	interface Props {
		isEmpty: boolean;
		onOpenSkills?: () => void;
		onOpenPageSource?: () => void;
	}

	let { isEmpty = false, onOpenSkills, onOpenPageSource }: Props = $props();
</script>

<div
	class={[
		'pointer-events-none mb-5 hidden px-4 text-center text-balance',
		isEmpty && 'mb-[calc(44dvh-8rem)] md:mb-8 pointer-events-auto block!'
	]}
>
	<div
		class="mb-4 inline-flex items-center gap-2.5 rounded-full border border-sky-400/25 bg-sky-500/10 px-3.5 py-1.5 text-xs font-medium text-sky-300 backdrop-blur-md"
	>
		<img
			src="{base}/neuria/neuria-logo.png"
			alt="Neuria"
			class="size-4 rounded-full object-cover"
		/>
		<span>Neuria · AreaWay IA</span>
		<span class="aw-pulse-dot" aria-hidden="true"></span>
	</div>

	<h1
		class="neuria-display-title mb-3 flex items-center justify-center gap-3 text-3xl font-bold tracking-tight md:text-5xl"
	>
		<span class="neuria-sparkle" aria-hidden="true">✷</span>
		<span>Como posso ajudar hoje?</span>
	</h1>

	<p class="mx-auto max-w-xl text-sm text-muted-foreground md:text-base">
		Copilot online sem instalação; outros modelos Cloud, OpenCode, Ollama &amp; GGUF com a ponte —
		além de análise de páginas web, skills em ficheiro e editores Officify.
	</p>

	<div class="mt-5 flex flex-wrap items-center justify-center gap-2">
		<button
			type="button"
			onclick={() => onOpenSkills?.()}
			class="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/70 px-3.5 py-1.5 text-xs font-medium transition hover:border-sky-400/50 hover:bg-sky-500/10"
		>
			<Sparkles class="size-3.5 text-sky-400" />
			<span>Skills Web ({skillsStore.activeSkills.length} ativas)</span>
		</button>
		<button
			type="button"
			onclick={() => onOpenPageSource?.()}
			class="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/70 px-3.5 py-1.5 text-xs font-medium transition hover:border-cyan-400/50 hover:bg-cyan-500/10"
		>
			<Globe class="size-3.5 text-cyan-400" />
			<span>Receber Página Web</span>
		</button>
		<span
			class="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/50 px-3 py-1.5 text-xs text-muted-foreground"
		>
			<Terminal class="size-3.5 text-violet-400" />
			<span>OpenCode &amp; GGUF</span>
		</span>
		<span
			class="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/50 px-3 py-1.5 text-xs text-muted-foreground"
		>
			<Cpu class="size-3.5 text-emerald-400" />
			<span>Contexto #context!#&amp;</span>
		</span>
	</div>
</div>
