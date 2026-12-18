<script lang="ts">
	import { officeFiles } from '$lib/officify/db.svelte';
	import { prefs } from '$lib/officify/prefs.svelte';
	import Segmented from '$lib/officify/Segmented.svelte';
	import SettingsCard from '$lib/officify/SettingsCard.svelte';
	import { setMode, userPrefersMode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';

	const colors = ['#c0845f', '#00a2e8', '#22b14c', '#ff7f27', '#a06be0', '#e05a7a'];
	let theme = $state<string>(userPrefersMode.current);
	let fileInput: HTMLInputElement;

	$effect(() => {
		setMode(theme as 'light' | 'dark' | 'system');
	});

	async function exportAll() {
		const a = document.createElement('a');

		a.href = URL.createObjectURL(new Blob([await officeFiles.exportAll()], { type: 'application/json' }));
		a.download = `officify-copia-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		toast.success('Cópia exportada');
	}
	async function importAll(e: Event) {
		const f = (e.currentTarget as HTMLInputElement).files?.[0];

		if (!f) return;

		try {
			toast.success(`${await officeFiles.importAll(await f.text())} ficheiros importados`);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'Não foi possível importar');
		}
		(e.currentTarget as HTMLInputElement).value = '';
	}
	async function clearAll() {
		if (confirm('Apagar todos os documentos, folhas e apresentações? Esta ação não pode ser desfeita.')) {
			await officeFiles.clear();
			toast.success('Ficheiros apagados');
		}
	}
</script>

<svelte:head><title>Conta · Officify</title></svelte:head>

<main class="mx-auto w-full max-w-2xl space-y-5 px-6 pt-14 pb-24">
	<header class="mb-8">
		<h1 class="text-4xl font-semibold tracking-tight">Conta</h1>
		<p class="mt-2 text-muted-foreground">As tuas preferências pessoais. Ficam guardadas neste computador.</p>
	</header>

	<SettingsCard title="Perfil">
		<div class="flex items-center gap-5">
			<span class="grid size-16 shrink-0 place-items-center rounded-2xl text-3xl font-semibold text-white" style="background:{prefs.user.color}">{prefs.user.name[0]?.toUpperCase()}</span>
			<div class="min-w-0 flex-1 space-y-3">
				<label class="block text-sm font-medium" for="name">Nome</label>
				<input id="name" class="w-full rounded-xl border border-border bg-background px-3 py-2" maxlength="30" bind:value={prefs.user.name} />
			</div>
		</div>
		<div class="mt-5 flex items-center gap-2" role="radiogroup" aria-label="Cor do avatar">
			{#each colors as c (c)}
				<button
					role="radio"
					aria-checked={prefs.user.color === c}
					aria-label="Cor {c}"
					class="size-8 rounded-full ring-offset-2 ring-offset-background transition {prefs.user.color === c ? 'ring-2 ring-foreground' : 'hover:scale-110'}"
					style="background:{c}"
					onclick={() => (prefs.user.color = c)}
				></button>
			{/each}
		</div>
	</SettingsCard>

	<SettingsCard title="Aparência" description="Escolhe o tema da aplicação.">
		<Segmented label="Tema" bind:value={theme} options={[{ label: 'Claro', value: 'light' }, { label: 'Escuro', value: 'dark' }, { label: 'Sistema', value: 'system' }]} />
	</SettingsCard>

	<SettingsCard title="Ao abrir" description="O ecrã que vês quando abres o Officify.">
		<Segmented label="Ecrã inicial" bind:value={prefs.user.start} options={[{ label: 'Workspace', value: 'workspace' }, { label: 'Assistente IA', value: 'chat' }]} />
	</SettingsCard>

	<SettingsCard title="Os meus dados" description="Os ficheiros ficam só neste navegador. Faz uma cópia de segurança para os guardares ou mudares de computador.">
		<div class="flex flex-wrap gap-2">
			<button class="rounded-xl border border-border px-4 py-2 text-sm hover:bg-accent" onclick={exportAll}>Exportar cópia</button>
			<button class="rounded-xl border border-border px-4 py-2 text-sm hover:bg-accent" onclick={() => fileInput.click()}>Importar cópia</button>
			<button class="rounded-xl px-4 py-2 text-sm text-destructive hover:bg-destructive/10" onclick={clearAll}>Apagar todos os ficheiros</button>
			<input bind:this={fileInput} type="file" accept="application/json,.json" class="hidden" onchange={importAll} />
		</div>
	</SettingsCard>
</main>
