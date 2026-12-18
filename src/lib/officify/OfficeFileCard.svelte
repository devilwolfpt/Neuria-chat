<script lang="ts">
	import { KINDS, officeFiles, type OfficeKind } from './db.svelte';
	import { downloadFile, fromMarkdown } from './formats';
	import { createFromReply, extractBody, fileOfMessage, intentOf } from './from-chat';
	import { ExternalLink } from '@lucide/svelte';
	import { KIND_TO_SLUG, openEditorInNewTab } from '$lib/neuria/editor-urls';
	import { activeMessages } from '$lib/stores/conversations.svelte';

	interface Props {
		messageId: string;
		content: string;
		/** true while this message is still being generated */
		streaming: boolean;
	}
	let { content, messageId, streaming }: Props = $props();

	const kind = $derived.by((): OfficeKind | null => {
		const list = activeMessages() as { id: string; role: string; content: string }[];
		const i = list.findIndex((m) => m.id === messageId);
		const users: string[] = [];

		for (let k = i - 1; k >= 0; k--) if (list[k].role === 'user') users.push(list[k].content ?? '');

		return users.length ? intentOf(users[0], users.slice(1)) : null;
	});

	let fileId = $state(fileOfMessage(messageId));
	let sawStreaming = $state(false);
	let error = $state('');
	let busy = $state(false);

	function download() {
		if (!kind) return;

		try {
			downloadFile(file?.title ?? KINDS[kind].label, fromMarkdown(kind, extractBody(content)));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function create() {
		if (!kind || busy) return;

		busy = true;
		error = '';
		try {
			fileId = await createFromReply(messageId, kind, content);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
	}

	async function openInNewTab() {
		if (!kind) return;

		let targetFile = file;

		if (!targetFile) {
			await create();
			targetFile = officeFiles.list.find((f) => f.id === fileId);
		}

		if (targetFile) {
			openEditorInNewTab(KIND_TO_SLUG[kind], $state.snapshot(targetFile));
		}
	}

	$effect(() => {
		if (streaming) sawStreaming = true;
	});
	$effect(() => {
		if (kind && !streaming && sawStreaming && !fileId && content.trim() && !busy) create();
	});

	const file = $derived(officeFiles.list.find((f) => f.id === fileId));
	$effect(() => {
		if (!officeFiles.loaded) officeFiles.refresh();
	});
</script>

{#if kind && !streaming && content.trim()}
	<div class="my-4 flex max-w-lg flex-wrap items-center gap-3 rounded-2xl border border-border bg-muted/30 p-3 backdrop-blur-md">
		<img src={KINDS[kind].icon} alt="" class="size-10 shrink-0 rounded-lg" />
		<div class="min-w-0 flex-1">
			<p class="truncate text-sm font-medium">{file?.title ?? KINDS[kind].label}</p>
			<p class="text-xs text-muted-foreground">{KINDS[kind].label} · .{KINDS[kind].ext}</p>
			{#if error}<p class="text-xs text-destructive">{error}</p>{/if}
		</div>
		<button class="rounded-xl border border-border px-3 py-1.5 text-sm hover:bg-accent" onclick={download}>
			Descarregar .{KINDS[kind].ext}
		</button>
		{#if fileId}
			<button
				type="button"
				onclick={openInNewTab}
				class="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90"
			>
				<span>Abrir noutra aba</span>
				<ExternalLink class="size-3.5" />
			</button>
		{:else}
			<button class="rounded-xl border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50" disabled={busy} onclick={create}>
				{busy ? 'A criar…' : 'Criar no Officify'}
			</button>
		{/if}
	</div>
{/if}
