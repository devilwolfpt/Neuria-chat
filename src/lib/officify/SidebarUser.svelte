<script lang="ts">
	import { prefs } from './prefs.svelte';
</script>

<a href="#/account" class="flex items-center gap-3 border-t border-border p-3 transition-colors hover:bg-accent/60" aria-label="Abrir definições de conta">
	<span class="grid size-10 shrink-0 place-items-center rounded-xl text-lg font-semibold text-white" style="background:{prefs.user.color}">{prefs.user.name[0]?.toUpperCase()}</span>
	<span class="min-w-0">
		<span class="block truncate font-medium">{prefs.user.name}</span>
		<span class="text-sm text-muted-foreground">Definições de conta</span>
	</span>
</a>
