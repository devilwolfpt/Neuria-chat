PONTE NEURIA PARA WINDOWS
=========================

Este executável contém apenas os componentes locais da ponte cloud da Neuria.
Não inclui a interface nem o restante projeto do site.

INSTALAÇÃO E ARRANQUE
---------------------
1. Abre Neuria-Bridge.exe com duplo clique.
2. Volta ao site Neuria e clica em Permitir & Ligar Ponte.
3. Para parar a ponte, abre novamente Neuria-Bridge.exe.

A janela do executável mostra as etapas da ativação. Se encontrar uma instância
antiga da Ponte Neuria, pode pará-la; abre o EXE novamente para iniciar a nova
instância. A ponte corre em segundo plano em http://127.0.0.1:5174, sem deixar
um terminal aberto. Os componentes são extraídos para a pasta local de dados.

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
- O processo termina quando desligas a ponte, fechas sessão no Windows ou
  desligas o PC.
