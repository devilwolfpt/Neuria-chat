@echo off
cd /d "%~dp0\..\.."
echo A instalar o motor GGUF (node-llama-cpp)...
call npm install node-llama-cpp
echo.
echo Concluido. Reinicia o servidor.
pause
