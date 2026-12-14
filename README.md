# Neuria · AreaWay IA Chat

Interface web individual de IA compatível com **GitHub Pages**, com design fundido **AreaWay + AI New** sobre base SvelteKit (llama-ui).

## Funcionalidades
- **Integração AreaWay Search**: recebe histórico, modelo ativo (cloud/bing-copilot, cloud/google-ai-mode, cloud/gemini-web, cloud/chatgpt-web), tokens de sessão e fontes citadas.
- **Receção de Páginas Web do Browser**: aceita código-fonte HTML completo via postMessage (
euria:page-source), BroadcastChannel ou URL.
- **Modelos Cloud, OpenCode & Locais**: suporte para scraping anónimo AreaWay, **OpenCode CLI**, **Ollama** e **GGUF** locais via ponte unificada (/server).
- **Skills Web como Ficheiro**: injetadas em texto nos pedidos aos modelos enquanto aparecem como ficheiros .md compactos na interface.
- **Compactação #context!#&**: resumida automaticamente a cada 5 respostas e ao trocar de modelo, ocultada da resposta visível e guardada como memória da conversa.
- **Editores Officify Separados**: atalhos e cartões de ficheiro abrem os editores autónomos (docs, sheets, slides, workspace) numa nova aba com transferência direta de dados.

## Ponte Local (server/)
Para ligar modelos locais (Ollama / GGUF), OpenCode e scraping Cloud ao site publicado no GitHub Pages:

`ash
cd server
npm install
node server.mjs
`

A ponte inicia por omissão em http://127.0.0.1:5174.
