PONTE NEURIA PARA WINDOWS
=========================

Este executável contém apenas os componentes locais da ponte cloud da Neuria.
Não inclui a interface nem o restante projeto do site.

INSTALAÇÃO E ARRANQUE
---------------------
1. Abre Neuria-Bridge.exe com duplo clique.
2. A ponte inicia em segundo plano e a janela tem um botão para abrir a Neuria
   Chat diretamente, sem digitalizar ou copiar links.
3. Fecha a janela para a recolher para a área de notificação do Windows.
4. Clica no ícone da Neuria junto ao relógio (ou na seta de ícones ocultos) para
   abrir o menu rápido. Escolhe “Abrir aplicação” para o painel completo;
   também podes iniciar/parar a ponte, abrir o site ou sair pelo menu.
   Se a aplicação já estiver na bandeja, abrir o EXE outra vez volta a mostrar
   o painel em vez de iniciar uma segunda cópia.

A aplicação instala uma cópia em %LOCALAPPDATA%\Neuria\CloudBridge e ativa
o arranque com o Windows por predefinição. Podes desativar essa opção na janela
ou no menu do ícone. A ponte corre em http://127.0.0.1:5174, sem deixar um
terminal aberto.

Chrome ou Edge instalado é necessário para Gemini Web e ChatGPT Web. Copilot
pode funcionar sem esses browsers.

O executável simplifica a instalação, mas não impede engenharia reversa nem
protege totalmente o código extraído. Como não está assinado digitalmente, o
Windows poderá mostrar um aviso de segurança.

NOTAS DE PRIVACIDADE
--------------------
- A ponte corre no teu próprio PC e só escuta em 127.0.0.1 (localhost).
- O tráfego de conversas dos modelos cloud vai para os respetivos fornecedores.
- A ponte não inclui o código-fonte do site Neuria.
- “Parar ponte” interrompe o servidor; “Sair e parar” também fecha a aplicação.
- Fechar apenas a janela mantém a aplicação e a ponte disponíveis na bandeja.
