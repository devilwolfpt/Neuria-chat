<script lang="ts">
	import { Download, X } from '@lucide/svelte';
	import { base } from '$app/paths';
	import * as Dialog from '$lib/components/ui/dialog';

	let { open = $bindable(false) }: { open: boolean } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="z-1000000" />
		<Dialog.Content
			class="z-1000001 max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] overflow-y-auto p-4 sm:max-w-lg sm:p-6"
			showCloseButton={false}
		>
			<Dialog.Header>
				<Dialog.Title>Descarregar a Ponte Neuria</Dialog.Title>
				<Dialog.Description>
					Gere a ponte a partir da janela ou do ícone na área de notificação do Windows.
				</Dialog.Description>
			</Dialog.Header>
			<Dialog.Close
				class="absolute top-2 right-2 grid size-11 place-items-center rounded-full border border-border/60 bg-background/80 text-foreground hover:bg-accent"
				aria-label="Fechar"
			>
				<X class="size-5" />
			</Dialog.Close>

			<div class="space-y-3 text-sm text-muted-foreground">
				<ol class="list-inside list-decimal space-y-2">
					<li>
						Descarrega e abre a aplicação escolhida:
						<strong>Neuria-Bridge.exe</strong> (Clássico · C#) ou
						<strong>Neuria-Bridge-Rust.exe</strong> (Moderno · Rust).
					</li>
					<li>
						Usa <strong>Abrir Neuria Chat</strong> na aplicação para abrir o site diretamente.
					</li>
					<li>
						Fecha a janela para a recolher para a área de notificação. Clica no ícone para abrir o
						menu ou escolhe <strong>Abrir aplicação</strong> para ver o painel completo.
					</li>
					<li>
						O arranque com o Windows fica ativo por predefinição e pode ser desligado na aplicação.
					</li>
				</ol>
				<p>
					Escolhe <strong>Sair e parar</strong> para parar a ponte e fechar a aplicação. Fechar apenas
					a janela mantém a ponte em segundo plano.
				</p>
				<p>
					No Android, descarrega o APK, inicia a ponte e configura o URL da rede local (por exemplo,
					<code>http://192.168.1.20:5174</code>) nas aplicações Neuria.
				</p>
				<p>
					Windows 10/11 x64. Chrome ou Edge é necessário para Gemini Web e ChatGPT Web. O executável
					inclui apenas os componentes locais da ponte, não o site Neuria. Os componentes são
					extraídos para o PC e podem ser inspecionados; um EXE não protege totalmente o código
					contra engenharia reversa. Como não está assinado digitalmente, o Windows também poderá
					mostrar um aviso de segurança.
				</p>
			</div>

			<div class="grid gap-3 pt-2 sm:grid-cols-2">
				<Dialog.Close
					class="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-accent sm:col-span-2"
				>
					Fechar
				</Dialog.Close>
				<a
					href="{base}/downloads/bridge/Neuria-Bridge.exe"
					download="Neuria-Bridge.exe"
					class="flex min-h-20 flex-col items-start justify-center gap-1 rounded-xl border border-violet-500/40 px-4 py-3 text-sm font-semibold text-violet-100 hover:bg-violet-500/10"
				>
					<span class="inline-flex items-center gap-2"
						><Download class="size-4" />Clássico · C#</span
					>
					<span class="text-xs font-normal text-muted-foreground">Para PCs mais antigos</span>
					<span class="text-xs font-normal text-violet-300">Neuria-Bridge.exe</span>
				</a>
				<a
					href="{base}/downloads/bridge/Neuria-Bridge-Rust.exe"
					download="Neuria-Bridge-Rust.exe"
					class="flex min-h-20 flex-col items-start justify-center gap-1 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-500"
				>
					<span class="inline-flex items-center gap-2"
						><Download class="size-4" />Moderno · Rust</span
					>
					<span class="text-xs font-normal text-violet-100/80"
						>Experiência moderna e responsiva</span
					>
					<span class="text-xs font-normal text-violet-100/80">Neuria-Bridge-Rust.exe</span>
				</a>
				<a
					href="{base}/downloads/bridge/Neuria-Bridge.apk"
					download="Neuria-Bridge.apk"
					class="sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold text-violet-200 hover:bg-accent"
				>
					<Download class="size-4" />
					Android APK
				</a>
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
