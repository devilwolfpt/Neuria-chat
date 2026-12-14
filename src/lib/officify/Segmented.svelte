<script lang="ts">
	let {
		options,
		value = $bindable(),
		label
	}: { options: { value: string; label: string }[]; value: string; label: string } = $props();
</script>

<div role="radiogroup" aria-label={label} class="inline-flex flex-wrap gap-1 rounded-xl bg-muted p-1">
	{#each options as o (o.value)}
		<button
			role="radio"
			aria-checked={value === o.value}
			class="rounded-lg px-4 py-1.5 text-sm transition {value === o.value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground'}"
			onclick={() => (value = o.value)}>{o.label}</button
		>
	{/each}
</div>
