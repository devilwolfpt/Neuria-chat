@echo off
setlocal
cd /d "%~dp0..\.."
set "PORT=5174"

rem Uso:
rem   iniciar-preview.bat            -> compila apenas se ainda nao existir dist
rem   iniciar-preview.bat --rebuild  -> compila sempre

if /i "%~1"=="--rebuild" goto build
if exist "dist\index.html" goto start_server

:build
echo A compilar o codigo...
if not exist "node_modules" call npm ci
call npm run build
if errorlevel 1 goto error
if not exist "dist\index.html" goto error

:start_server
echo A servir: %CD%\dist
start "llama-ui server" python -m http.server %PORT% --bind 127.0.0.1 --directory "%CD%\dist"
timeout /t 2 >nul
start "" http://127.0.0.1:%PORT%/
echo.
echo Interface aberta em http://127.0.0.1:%PORT%/
echo Podes fechar esta janela.
exit /b 0

:error
echo.
echo Nao foi possivel compilar a interface. Executa "npm ci" e "npm run build" para ver o erro.
pause
exit /b 1
