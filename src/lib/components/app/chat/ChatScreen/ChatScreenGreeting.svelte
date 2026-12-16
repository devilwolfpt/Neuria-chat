<script lang="ts">
	interface Props {
		isEmpty: boolean;
	}

	let { isEmpty = false }: Props = $props();
</script>

<div
	class={[
		'pointer-events-none mb-5 hidden px-4 text-center text-balance',
		isEmpty && 'mb-[calc(44dvh-8rem)] md:mb-8 pointer-events-auto block!'
	]}
>
	<h1
		class="neuria-display-title mb-3 flex items-center justify-center gap-3 text-3xl font-bold tracking-tight md:text-5xl"
	>
		<span class="neuria-sparkle" aria-hidden="true">✷</span>
		<span>Como posso ajudar hoje?</span>
	</h1>
</div>
