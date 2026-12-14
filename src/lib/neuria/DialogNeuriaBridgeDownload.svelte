<script lang="ts">
	import { Download } from '@lucide/svelte';
	import { base } from '$app/paths';
	import * as Dialog from '$lib/components/ui/dialog';

	let { open = $bindable(false) }: { open: boolean } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="z-1000000" />
		<Dialog.Content class="z-1000001 max-w-lg">
			<Dialog.Header>
				<Dialog.Title>Descarregar a Ponte Neuria</Dialog.Title>
				<Dialog.Description>
					A ponte permite usar os modelos cloud scraper sem abrir uma janela de terminal.
				</Dialog.Description>
			</Dialog.Header>

			<div class="space-y-3 text-sm text-muted-foreground">
				<ol class="list-inside list-decimal space-y-2">
					<li>Descarrega e extrai o ZIP para uma pasta no teu PC.</li>
					<li>Abre <strong>Start-Neuria-Bridge.bat</strong> com duplo clique.</li>
					<li>Volta a esta página e clica em <strong>Permitir &amp; Ligar Ponte</strong>.</li>
				</ol>
				<p>
					A ponte corre em segundo plano no teu PC. Para a desligar, abre
					<strong>Stop-Neuria-Bridge.bat</strong> na pasta extraída.
				</p>
				<p>
					Windows 10/11 x64. Chrome ou Edge é necessário para Gemini Web e ChatGPT Web. O ZIP contém
					Node.js portátil e apenas a ponte, não o código-fonte do site.
				</p>
			</div>

			<div class="flex flex-wrap justify-end gap-2 pt-2">
				<Dialog.Close
					class="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
				>
					Fechar
				</Dialog.Close>
				<a
					href="{base}/downloads/bridge/neuria-bridge-windows.zip"
					download="neuria-bridge-windows.zip"
					class="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500"
				>
					<Download class="size-4" />
					Descarregar ZIP
				</a>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
