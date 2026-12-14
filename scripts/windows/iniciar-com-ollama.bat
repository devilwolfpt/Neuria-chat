@echo off
setlocal
cd /d "%~dp0..\.."
title Chat code Ollama

where node >nul 2>&1
if errorlevel 1 goto :no_node

if not exist "dist\index.html" goto :build
goto :run

:build
echo.
echo A compilar a interface (so na primeira vez)...
echo.
if not exist "node_modules" call npm ci
call npm run build
if not exist "dist\index.html" goto :build_fail

:run
if not exist "node_modules\node-llama-cpp" (
  echo.
  echo A instalar o motor GGUF (so na primeira vez)...
  call npm install node-llama-cpp
)
echo.
echo A abrir a interface em http://127.0.0.1:5174/
echo (fecha esta janela para parar o servidor)
echo.
start "" "http://127.0.0.1:5174/"
node "servidor-ollama.mjs"
pause
exit /b 0

:no_node
echo.
echo Node.js nao encontrado.
echo Instala em https://nodejs.org e volta a executar este ficheiro.
echo.
pause
exit /b 1

:build_fail
echo.
echo Falha ao compilar a interface.
echo Na pasta do projeto, executa: npm ci ^&^& npm run build
echo.
pause
exit /b 1
