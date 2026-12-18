PONTE NEURIA PARA WINDOWS · MODERNA (RUST)
==========================================

Este executável contém a aplicação Rust e os componentes locais da ponte cloud
da Neuria. Não inclui a interface nem o restante projeto do site.

INSTALAÇÃO E ARRANQUE
---------------------
1. Abre Neuria-Bridge-Rust.exe com duplo clique.
2. A aplicação instala os componentes da ponte em
   %LOCALAPPDATA%\Neuria\CloudBridge e inicia o serviço local.
3. Usa a janela ou o ícone junto ao relógio do Windows para controlar a ponte
   e abrir o site Neuria Chat.
4. Fechar a janela recolhe a aplicação para a área de notificação. Usa
   “Sair e parar” para fechar a aplicação e parar a ponte.

A ponte corre em http://127.0.0.1:5174 e não requer um terminal aberto. O
arranque com o Windows fica ativo por predefinição e pode ser alterado nas
definições da aplicação.

Chrome ou Edge instalado é necessário para Gemini Web e ChatGPT Web. Copilot
pode funcionar sem esses browsers.

NOTAS DE PRIVACIDADE
--------------------
- A ponte corre no teu próprio PC e só escuta em 127.0.0.1 (localhost).
- O tráfego de conversas dos modelos cloud vai para os respetivos fornecedores.
- A ponte não inclui o código-fonte do site Neuria.
- Como o executável não está assinado digitalmente, o Windows poderá mostrar
  um aviso de segurança.
