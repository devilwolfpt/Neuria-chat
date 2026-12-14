<script lang="ts">
	import { ExternalLink, House, MessageSquare } from '@lucide/svelte';
	import { page } from '$app/state';
	import { ROUTES } from '$lib/constants';
	import { KIND_TO_SLUG, openEditorInNewTab, resolveEditorBaseUrl } from '$lib/neuria/editor-urls';
	import { KINDS, officeFiles, formatDate, type OfficeKind } from './db.svelte';
	import { onMount } from 'svelte';

	let { class: className = '' }: { class?: string } = $props();
	onMount(() => officeFiles.refresh());

	const hash = $derived(page.url.hash || '#/');
	const base = 'flex items-center gap-3 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-accent';
	const on = 'bg-accent font-medium';
	const recent = $derived(officeFiles.list.slice(0, 4));
</script>

<nav class="flex flex-col gap-0.5 {className}" aria-label="Aplicações">
	<a href={ROUTES.NEW_CHAT} class="{base} {hash === '#/' || hash.includes('/chat/') ? on : ''}">
		<MessageSquare class="mx-1.5 size-5 text-muted-foreground" />Assistente IA
	</a>
	<a href={resolveEditorBaseUrl('workspace')} target="_blank" rel="noopener" class={base}>
		<House class="mx-1.5 size-5 text-muted-foreground" />
		<span class="flex-1">Workspace</span>
		<ExternalLink class="size-3.5 text-muted-foreground" />
	</a>
	{#each Object.entries(KINDS) as [k, v] (k)}
		<a
			href={resolveEditorBaseUrl(KIND_TO_SLUG[k as OfficeKind])}
			target="_blank"
			rel="noopener"
			class={base}
		>
			<img src={v.icon} alt="" class="size-7 object-contain" />
			<span class="flex-1">{v.label}s</span>
			<ExternalLink class="size-3.5 text-muted-foreground" />
		</a>
	{/each}
</nav>

{#if recent.length}
	<div class="mt-4 px-2 {className}">
		<p class="px-2.5 pb-1 text-xs text-muted-foreground">Recentes do Office</p>
		{#each recent as f (f.id)}
			<button
				type="button"
				onclick={() => openEditorInNewTab(KIND_TO_SLUG[f.kind], $state.snapshot(f))}
				class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-accent"
				title={`${f.title} · ${formatDate(f.modified)} (abre noutra aba)`}
			>
				<img src={KINDS[f.kind].icon} alt="" class="size-5 object-contain" />
				<span class="min-w-0 flex-1 truncate">{f.title}</span>
				<ExternalLink class="size-3 shrink-0 text-muted-foreground" />
			</button>
		{/each}
	</div>
{/if}

<p class="mt-4 px-4.5 pb-1 text-xs text-muted-foreground">Conversas</p>
