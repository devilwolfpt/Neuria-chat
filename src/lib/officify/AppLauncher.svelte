<script lang="ts">
	import { KINDS, officeFiles, type OfficeKind } from './db.svelte';
	import { ExternalLink } from '@lucide/svelte';
	import { KIND_TO_SLUG, openEditorInNewTab, resolveEditorBaseUrl } from '$lib/neuria/editor-urls';

	let open = $state(false);
	async function create(kind: OfficeKind) {
		open = false;
		const created = await officeFiles.create(kind);

		openEditorInNewTab(KIND_TO_SLUG[kind], created);
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="fixed top-3 right-4 z-50 hidden md:block">
	<button
		class="rounded-full p-2.5 hover:bg-accent"
		aria-label="Apps do Officify"
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		<svg viewBox="0 0 24 24" class="size-6" fill="currentColor" aria-hidden="true">
			{#each [5, 12, 19] as x (x)}{#each [5, 12, 19] as y (y)}<circle
						cx={x}
						cy={y}
						r="1.8"
					/>{/each}{/each}
		</svg>
	</button>
	{#if open}
		<div
			class="absolute right-0 mt-2 w-72 rounded-2xl border border-border bg-popover p-2 shadow-xl"
		>
			<a
				href="#/"
				class="flex items-center gap-3 rounded-xl p-2 hover:bg-accent"
				onclick={() => (open = false)}
			>
				<span class="grid size-10 place-items-center rounded-lg bg-muted text-lg">💬</span>
				<span class="flex-1">Neuria Chat IA</span>
			</a>
			<a
				href={resolveEditorBaseUrl('workspace')}
				target="_blank"
				rel="noopener"
				class="flex items-center gap-3 rounded-xl p-2 hover:bg-accent"
				onclick={() => (open = false)}
			>
				<span class="grid size-10 place-items-center rounded-lg bg-muted text-lg">🗂️</span>
				<span class="flex-1">Workspace</span>
				<ExternalLink class="size-4 text-muted-foreground" />
			</a>
			<hr class="my-1 border-border" />
			{#each Object.entries(KINDS) as [kind, k] (kind)}
				<button
					class="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-accent"
					onclick={() => create(kind as OfficeKind)}
				>
					<img src={k.icon} alt="" class="size-10" />
					<span class="flex-1">{k.newLabel}</span>
					<ExternalLink class="size-4 text-muted-foreground" />
				</button>
			{/each}
		</div>
	{/if}
</div>
