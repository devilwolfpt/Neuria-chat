# Neuria · AreaWay IA Chat

Interface web individual de IA compatível com **GitHub Pages**, com design fundido **AreaWay + AI New** sobre base SvelteKit (llama-ui).

## Funcionalidades

- **Integração AreaWay Search**: recebe histórico, modelo ativo (cloud/bing-copilot, cloud/google-ai-mode, cloud/gemini-web, cloud/chatgpt-web), tokens de sessão e fontes citadas.
- **Receção de Páginas Web do Browser**: aceita código-fonte HTML completo via postMessage (neuria:page-source), BroadcastChannel ou URL.
- **Modelos Cloud, OpenCode & Locais**: Copilot online sem instalação; os restantes modelos Cloud, **OpenCode CLI**, **Ollama** e **GGUF** usam a ponte (/server).
- **Skills Web como Ficheiro**: injetadas em texto nos pedidos aos modelos enquanto aparecem como ficheiros .md compactos na interface.
- **Compactação #context!#&**: resumida automaticamente a cada 5 respostas e ao trocar de modelo, ocultada da resposta visível e guardada como memória da conversa.
- **Editores Officify Separados**: atalhos e cartões de ficheiro abrem os editores autónomos (docs, sheets, slides, workspace) numa nova aba com transferência direta de dados.

## Ponte Local (server/)

O Copilot está disponível online através do serviço da AreaWay e funciona sem instalar ou abrir a ponte e sem descarregar o EXE. As conversas são enviadas ao serviço do Copilot.

Os restantes modelos Cloud, OpenCode, Ollama e GGUF continuam a usar a ponte local e exigem o EXE:

`ash
cd server
npm install
node server.mjs
`

A ponte inicia por omissão em http://127.0.0.1:5174.
