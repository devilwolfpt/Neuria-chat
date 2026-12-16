<script lang="ts">
	import { Globe, Plug, Search, Server, Settings, Sparkles, SquarePen } from '@lucide/svelte';
	import { ROUTES } from '$lib/constants';
	import { neuriaUi } from '$lib/neuria/ui.svelte';
	import { ui } from './ui.svelte';

	const link = [
		{ href: ROUTES.NEW_CHAT, label: 'Novo chat', icon: SquarePen },
		null,
		{ href: ROUTES.MCP_SERVERS, label: 'Servidores MCP', icon: Plug },
		{ href: `${ROUTES.SETTINGS}/general`, label: 'Definições da IA', icon: Settings }
	];
	const cls =
		'grid size-10 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground';
</script>

<nav
	class="fixed top-3 right-3 z-40 hidden flex-col gap-1 rounded-2xl border border-border/60 bg-background/70 p-1.5 backdrop-blur-xl md:flex"
	aria-label="Atalhos"
>
	{#each link as it, i (i)}
		{#if it}
			<a href={it.href} title={it.label} aria-label={it.label} class={cls}
				><it.icon class="size-[18px]" /></a
			>
		{:else}
			<button
				title="Pesquisar (Ctrl+K)"
				aria-label="Pesquisar"
				class={cls}
				onclick={() => (ui.search = true)}
			>
				<Search class="size-[18px]" />
			</button>
		{/if}
	{/each}
	<hr class="my-0.5 border-border/60" />
	<button
		title="Skills Web"
		aria-label="Skills Web"
		class={cls}
		onclick={() => (neuriaUi.skillsOpen = true)}
	>
		<Sparkles class="size-[18px] text-sky-400" />
	</button>
	<button
		title="Página Web do Browser"
		aria-label="Página Web do Browser"
		class={cls}
		onclick={() => (neuriaUi.pageSourceOpen = true)}
	>
		<Globe class="size-[18px] text-cyan-400" />
	</button>
	<button
		title="Ponte & Editores GitHub"
		aria-label="Ponte & Editores GitHub"
		class={cls}
		onclick={() => (neuriaUi.bridgeSettingsOpen = true)}
	>
		<Server class="size-[18px] text-violet-400" />
	</button>
</nav>
