PONTE NEURIA PARA WINDOWS
========================

Este arquivo contém apenas a ponte cloud da Neuria. Não inclui a interface,
os ficheiros-fonte do site, modelos locais, Ollama, GGUF ou OpenCode.

INSTALAÇÃO E ARRANQUE
---------------------
1. Descarrega e extrai o ZIP para uma pasta normal do teu PC.
2. Faz duplo clique em Start-Neuria-Bridge.bat.
3. Volta ao site Neuria e liga a ponte local.

A ponte inicia em segundo plano em http://127.0.0.1:5174. A janela do terminal
não precisa de ficar aberta. O arquivo inclui um runtime Node.js portátil.
Para desligar a ponte, faz duplo clique em Stop-Neuria-Bridge.bat.

Chrome ou Edge instalado é necessário para Gemini Web e ChatGPT Web. Copilot
pode funcionar sem esses browsers.

NOTAS DE PRIVACIDADE
--------------------
- A ponte corre no teu próprio PC e só escuta em 127.0.0.1 (localhost).
- O tráfego de conversas dos modelos cloud vai para os respetivos fornecedores.
- A ponte não inclui nem publica o código-fonte do site Neuria.
- O processo termina quando desligas a ponte, fechas sessão no Windows ou
  desligas o PC.

Se o Windows bloquear os ficheiros por terem sido descarregados da Internet,
confirma que o ZIP veio do site oficial da Neuria antes de permitir a execução.
