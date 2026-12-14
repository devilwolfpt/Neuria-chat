<script lang="ts">
	import type { Snippet } from 'svelte';
	let { title, description, children }: { title: string; description?: string; children: Snippet } = $props();
</script>

<section class="rounded-2xl border border-border bg-muted/30 p-6">
	<h2 class="text-base font-semibold">{title}</h2>
	{#if description}<p class="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>{/if}
	<div class="mt-5">{@render children()}</div>
</section>
