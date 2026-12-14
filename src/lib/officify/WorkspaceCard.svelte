<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import { KIND_TO_SLUG, openEditorInNewTab, resolveEditorBaseUrl } from '$lib/neuria/editor-urls';
	import { KINDS, formatDate, officeFiles } from './db.svelte';
	import { onMount } from 'svelte';

	onMount(() => officeFiles.refresh());
	const recent = $derived(officeFiles.list.slice(0, 3));
</script>

<section class="pointer-events-auto mx-auto mt-8 hidden w-full max-w-3xl rounded-3xl border border-border/50 bg-muted/40 p-4 backdrop-blur-md md:block" aria-label="Workspace">
	<div class="mb-2 flex items-center justify-between">
		<h2 class="font-semibold" style="color:{KINDS.doc.color}">Office Separado (Workspace)</h2>
		<a href={resolveEditorBaseUrl('workspace')} target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
			<span>Abrir noutra aba</span>
			<ExternalLink class="size-3.5" />
		</a>
	</div>
	{#if recent.length}
		<ul>
			{#each recent as f (f.id)}
				<li class="flex items-center gap-3 py-1.5">
					<img src={KINDS[f.kind].icon} alt={KINDS[f.kind].label} class="size-11" />
					<button
						type="button"
						onclick={() => openEditorInNewTab(KIND_TO_SLUG[f.kind], $state.snapshot(f))}
						class="min-w-0 flex-1 text-left"
					>
						<span class="block truncate font-medium hover:underline">{f.title}</span>
						<span class="text-sm text-muted-foreground">Criado a {formatDate(f.created)}</span>
					</button>
					<button
						type="button"
						onclick={() => openEditorInNewTab(KIND_TO_SLUG[f.kind], $state.snapshot(f))}
						class="inline-flex items-center gap-1 text-sm font-medium hover:underline"
						style="color:{KINDS[f.kind].color}"
					>
						<span>Abrir</span>
						<ExternalLink class="size-3.5" />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="py-2 text-sm text-muted-foreground">Cria documentos, folhas de cálculo e apresentações no menu lateral ou pede à IA para gerar — cada editor abre na sua própria aba.</p>
	{/if}
</section>
