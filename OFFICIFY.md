# Officify

Novidades sobre o chat original:

- `#/office` — Workspace com Documentos, Folhas de cálculo e Apresentações (guardados no IndexedDB, base "Officify").
- Cada editor tem um painel "Assistente local" que usa `/v1/chat/completions` e `/v1/models` (Ollama via `servidor-ollama.mjs`).
- Ícones teus em `static/officify/` (doc.png, sheet.png, slides.png).
- Botão de apps (9 pontos) no canto superior direito e cartão Workspace na página inicial do chat.

Código novo: `src/lib/officify/` e `src/routes/office/`.

Para testar: `npm ci && npm run build && node servidor-ollama.mjs`

## Modelos GGUF (sem Ollama)

1. `npm install node-llama-cpp` (uma vez; no Windows: `scripts\windows\instalar-motor-gguf.bat`)
2. `node servidor-ollama.mjs`
3. Em **Assistente nos ficheiros** (`#/ai`) carrega em "Escolher ficheiro .gguf…", ou usa "+ GGUF" no painel do assistente.

Também podes pôr os `.gguf` na pasta `modelos/`. O Ollama passa a ser opcional; os modelos GGUF aparecem também no chat.

## Criar ficheiros a partir do chat

No chat, pedidos como "cria um documento / folha de cálculo / apresentação" criam automaticamente o ficheiro no Officify e mostram um cartão com o botão Abrir. Código: src/lib/officify/from-chat.ts e OfficeFileCard.svelte.

## Ficheiros reais (.docx / .xlsx / .pptx)

`src/lib/officify/formats/` gera Word, Excel e PowerPoint verdadeiros, sem dependências novas (zip + XML escritos à mão):
- `fromMarkdown(kind, texto)` — converte a resposta da IA (markdown/CSV) em ficheiro. Usado pelo botão **Descarregar** do cartão no chat.
- `fromStored(kind, título, conteúdo)` — converte o que os editores guardam. Usado pelo botão **Exportar**.
- Apresentações: layouts título, secção, pontos, duas colunas, tabela, gráfico, citação e números; notas do orador com `Notas: …`; gráficos com `gráfico barras|linha|circular`.
Validado com python-docx, openpyxl, python-pptx e LibreOffice.

## Editor de apresentações (novo)

- Cada editor é uma app própria: `#/slides/<id>`, `#/docs/<id>`, `#/sheets/<id>` (as listas continuam em `#/office/<tipo>`; `#/office/<tipo>/<id>` também funciona). Página partilhada: `src/lib/officify/EditorPage.svelte`.
- `SlidesEditor.svelte`: miniaturas (arrastar para reordenar), tela com seleção, mover com guias de alinhamento, redimensionar, rodar (Shift = 15°), barra flutuante por tipo de elemento, Ctrl+Z/Y/D, setas, Del; painéis IA, Blocos, Texto, Gráficos, Infografia, Tabelas, Imagens, Formas; modo apresentar; notas; cor do tema.
- Os diapositivos guardam elementos (texto, formas, linhas/setas, gráficos, tabelas, imagens) em `{ v: 2, accent, slides }`. Conteúdo antigo (título + tópicos) é migrado ao abrir.
- A IA devolve JSON (layouts title/section/bullets/two/table/chart/quote/stats) e `editor.ts` converte para diapositivos editáveis; se o modelo responder em markdown, usa-se `mdToDeck`.
- Exportação .pptx: formas com contorno, rotação, setas, gráficos (barras, barras horizontais, linhas, circular, anel) como formas nativas, tabelas e imagens PNG/JPEG.
- Lógica testável sem navegador em `editor.ts` (redimensionar com rotação, rodar, snap, histórico).
