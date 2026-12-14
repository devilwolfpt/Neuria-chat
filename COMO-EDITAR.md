# Como editar esta interface

Este repositório contém o **código-fonte legível** da interface (Svelte + TypeScript). A pasta `dist/` é apenas o resultado compilado (gerado por `npm run build` e ignorado pelo git): **edita o código em `src/`, nunca o `dist/`.**

## Estrutura

```
src/
  routes/                  páginas da aplicação (#/, #/chat, #/settings, #/mcp-servers)
  lib/
    components/app/        componentes visuais (chat, sidebar, diálogos, definições)
    components/ui/         componentes base (botões, menus, inputs, etc.)
    stores/                estado da aplicação (conversas, mensagens, modelos, definições)
    services/              chamadas à API e base de dados local (IndexedDB)
    types/                 tipos TypeScript
    constants/             chaves, endpoints e valores por omissão
    utils/                 funções auxiliares
  styles/ e app.css        estilos globais
static/                    ícones, manifest PWA e imagens
tests/                     testes
```

Pontos de partida úteis:

- `src/lib/components/app/chat/ChatScreen/` — ecrã principal do chat
- `src/lib/stores/chat.svelte.ts` — envio/streaming de mensagens
- `src/lib/services/chat.service.ts` — chamada a `/v1/chat/completions`
- `src/lib/stores/conversations.svelte.ts` — conversas e histórico local
- `src/lib/stores/settings.svelte.ts` — definições do utilizador

## Abrir para editar

```bash
code .
```

(No Windows também podes usar `scripts\windows\abrir-no-vscode.bat`.)

## Pré-visualizar

```bash
npm ci
npm run build
node servidor-ollama.mjs   # http://127.0.0.1:5174/
```

No Windows: `scripts\windows\iniciar-com-ollama.bat` (e `recompilar-e-abrir.bat` depois de editar).

> Sem um backend (Ollama através de `servidor-ollama.mjs`, ou um `llama-server`) a interface abre, mas o campo de mensagem fica desativado. Em desenvolvimento (`npm run dev`) o Vite faz proxy de `/v1`, `/props`, `/models`, `/slots`, `/tools` e `/cors-proxy` para `VITE_PUBLIC_SERVER_ORIGIN` (por omissão `http://localhost:8080`).

Para ligar a outro endereço, cria um ficheiro `.env` na raiz com:

```
VITE_PUBLIC_SERVER_ORIGIN=http://localhost:11434
```

## Comandos úteis

```
npm ci          # instalar dependências
npm run build   # gerar novo build estático em dist/
npm run check   # verificar erros de TypeScript/Svelte
npm run lint    # verificar estilo
```

## Versão do código

Código obtido do repositório `ggml-org/llama.cpp`, commit `0b1bad14` (pasta `tools/ui`), que corresponde à geração da interface que tinhas no build estático.
