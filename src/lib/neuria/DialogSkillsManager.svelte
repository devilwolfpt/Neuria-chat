<script lang="ts">
	import { skillsStore } from './skills.svelte';
	import { Check, Plus, Sparkles, Trash2, X } from '@lucide/svelte';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let newTitle = $state('');
	let newContent = $state('');
	let expandedId = $state<string | null>(null);

	function createSkill(e: Event) {
		e.preventDefault();

		if (!newTitle.trim() || !newContent.trim()) return;

		skillsStore.addCustom(newTitle, newContent);
		newTitle = '';
		newContent = '';
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-[9999] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
		onclick={() => (open = false)}
	>
		<div
			class="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-sky-400/25 bg-popover shadow-2xl"
			role="dialog"
			aria-label="Skills da Neuria"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
		>
			<header class="flex items-center justify-between border-b border-border px-6 py-4">
				<div class="flex items-center gap-2.5">
					<Sparkles class="size-5 text-sky-400" />
					<div>
						<h2 class="text-base font-semibold">Skills Web &amp; Assistente</h2>
						<p class="text-xs text-muted-foreground">
							Enviadas como ficheiros virtuais na UI; os modelos Cloud recebem o texto oculto automaticamente.
						</p>
					</div>
				</div>
				<button class="rounded-xl p-1.5 hover:bg-accent" onclick={() => (open = false)} aria-label="Fechar">
					<X class="size-4" />
				</button>
			</header>

			<div class="flex-1 space-y-3 overflow-y-auto p-6">
				{#each skillsStore.all as skill (skill.id)}
					{@const active = skillsStore.isActive(skill.id)}
					<div class="rounded-2xl border border-border bg-muted/20 p-4">
						<div class="flex items-start gap-3">
							<button
								type="button"
								onclick={() => skillsStore.toggle(skill.id)}
								class="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition {active
									? 'border-sky-400 bg-sky-500 text-white'
									: 'border-border bg-background'}"
								aria-label="Ativar {skill.title}"
							>
								{#if active}<Check class="size-3.5" />{/if}
							</button>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-medium text-sm">{skill.title}</span>
									<code class="rounded bg-muted px-1.5 py-0.5 text-[11px] text-sky-400">{skill.filename}</code>
								</div>
								<p class="mt-1 text-xs text-muted-foreground">{skill.description}</p>
								<button
									type="button"
									class="mt-2 text-xs text-sky-400 hover:underline"
									onclick={() => (expandedId = expandedId === skill.id ? null : skill.id)}
								>
									{expandedId === skill.id ? 'Ocultar instruções' : 'Ver instruções (.md)'}
								</button>
								{#if expandedId === skill.id}
									<pre class="mt-2 max-h-44 overflow-auto rounded-xl border border-border bg-background/80 p-3 text-xs whitespace-pre-wrap">{skill.content}</pre>
								{/if}
							</div>
							{#if !skill.builtin}
								<button
									type="button"
									class="rounded-lg p-1.5 text-muted-foreground hover:text-destructive"
									onclick={() => skillsStore.removeCustom(skill.id)}
									aria-label="Remover skill"
								>
									<Trash2 class="size-4" />
								</button>
							{/if}
						</div>
					</div>
				{/each}

				<form class="space-y-2.5 rounded-2xl border border-dashed border-border p-4" onsubmit={createSkill}>
					<p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Nova Skill Personalizada</p>
					<input
						class="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-sky-400"
						placeholder="Nome da skill (ex.: Extrator de Preços E-commerce)"
						bind:value={newTitle}
					/>
					<textarea
						class="h-24 w-full rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none focus:border-sky-400"
						placeholder="Instruções em Markdown que a IA deve respeitar..."
						bind:value={newContent}
					></textarea>
					<button
						type="submit"
						disabled={!newTitle.trim() || !newContent.trim()}
						class="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
					>
						<Plus class="size-3.5" /> Adicionar e Ativar
					</button>
				</form>
			</div>
		</div>
	</div>
{/if}
