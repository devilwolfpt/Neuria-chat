<script lang="ts">
	import { ggufBrowse, ggufInstall, ggufStatus } from './gguf';
	import { FolderOpen, LoaderCircle } from '@lucide/svelte';
	import { modelsStore } from '$lib/stores/models.svelte';
	import { toast } from 'svelte-sonner';

	let busy = $state(false);

	async function pick() {
		busy = true;
		try {
			const { id } = await ggufBrowse();

			if (!id) return;

			const st = await ggufStatus();

			if (!st.engine) {
				toast.info('A instalar o motor GGUF (só na primeira vez, pode demorar alguns minutos)…');
				await ggufInstall();
			}

			await modelsStore.fetch(true);
			toast.success(`Modelo adicionado: ${id}`);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		} finally {
			busy = false;
		}
	}
</script>

<button
	type="button"
	class="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
	title="Carregar modelo (.gguf) do computador"
	aria-label="Carregar modelo .gguf"
	disabled={busy}
	onclick={pick}
>
	{#if busy}<LoaderCircle class="size-4 animate-spin" />{:else}<FolderOpen class="size-4" />{/if}
</button>
