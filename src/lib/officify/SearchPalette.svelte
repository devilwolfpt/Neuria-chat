<script lang="ts">
	import { goto } from '$app/navigation';
	import { ExternalLink } from '@lucide/svelte';
	import { KIND_TO_SLUG, openEditorInNewTab } from '$lib/neuria/editor-urls';
	import { conversations } from '$lib/stores/conversations.svelte';
	import { RouterService } from '$lib/services/router.service';
	import { KINDS, officeFiles, type OfficeFile } from './db.svelte';
	import { ui } from './ui.svelte';

	let q = $state('');
	const needle = $derived(q.trim().toLowerCase());
	const files = $derived(
		officeFiles.list.filter((f) => !needle || f.title.toLowerCase().includes(needle)).slice(0, 6)
	);
	const chats = $derived(
		needle ? conversations().filter((c: { name: string }) => c.name.toLowerCase().includes(needle)).slice(0, 6) : []
	);

	$effect(() => {
		if (ui.search) {
			q = '';
			officeFiles.refresh();
		}
	});
	function go(href: string) {
		ui.search = false;
		goto(href);
	}
	function openFile(f: OfficeFile) {
		ui.search = false;
		openEditorInNewTab(KIND_TO_SLUG[f.kind], $state.snapshot(f));
	}
	function focusMe(node: HTMLInputElement) {
		node.focus();
	}
	function onkey(e: KeyboardEvent) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			ui.search = !ui.search;
		} else if (e.key === 'Escape') ui.search = false;
	}
</script>

<svelte:window onkeydown={onkey} />

{#if ui.search}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="fixed inset-0 z-[9999] grid place-items-start justify-center bg-black/50 px-4 pt-[15vh] backdrop-blur-sm" onclick={() => (ui.search = false)}>
		<div
			class="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover shadow-2xl"
			role="dialog"
			aria-label="Pesquisar"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
		>
			<input
				use:focusMe
				bind:value={q}
				placeholder="Pesquisar ficheiros e conversas…"
				class="w-full border-b border-border bg-transparent px-5 py-4 text-base outline-none"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						if (files[0]) openFile(files[0]);
						else if (chats[0]) go(RouterService.chat(chats[0].id));
					}
				}}
			/>
			<div class="max-h-96 overflow-auto p-2">
				{#if files.length}
					<p class="px-3 py-1 text-xs text-muted-foreground">Ficheiros Office (abrem noutra aba)</p>
					{#each files as f (f.id)}
						<button class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent" onclick={() => openFile(f)}>
							<img src={KINDS[f.kind].icon} alt="" class="size-7 object-contain" />
							<span class="min-w-0 flex-1 truncate">{f.title}</span>
							<ExternalLink class="size-3.5 text-muted-foreground" />
						</button>
					{/each}
				{/if}
				{#if chats.length}
					<p class="px-3 py-1 pt-3 text-xs text-muted-foreground">Conversas</p>
					{#each chats as c (c.id)}
						<button class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent" onclick={() => go(RouterService.chat(c.id))}>
							<span class="grid size-7 place-items-center text-base">💬</span>
							<span class="truncate">{c.name}</span>
						</button>
					{/each}
				{/if}
				{#if !files.length && !chats.length}
					<p class="px-3 py-6 text-center text-sm text-muted-foreground">Sem resultados para “{q}”.</p>
				{/if}
			</div>
		</div>
	</div>
{/if}
