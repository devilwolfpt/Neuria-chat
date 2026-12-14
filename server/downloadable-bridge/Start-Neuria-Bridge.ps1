$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodePath = Join-Path $root 'node.exe'

if (-not (Test-Path $nodePath)) {
	$systemNode = Get-Command node.exe -ErrorAction SilentlyContinue
	if (-not $systemNode) {
		throw 'O runtime Node.js não está no arquivo. Descarrega novamente o ZIP oficial da Ponte Neuria.'
	}
	$nodePath = $systemNode.Source
}

$versionOutput = & $nodePath --version
if ($LASTEXITCODE -ne 0 -or $versionOutput -notmatch '^v?(\d+)') {
	throw 'Não foi possível verificar a versão do Node.js.'
}
if ([int]$Matches[1] -lt 20) {
	throw "A ponte requer Node.js 20 ou superior; foi detetada a versão $versionOutput."
}
if (-not (Test-Path (Join-Path $root 'node_modules\cheerio\package.json')) -or
	-not (Test-Path (Join-Path $root 'node_modules\playwright-core\package.json'))) {
	throw 'O pacote está incompleto. Descarrega novamente o arquivo oficial da Ponte Neuria.'
}

$baseUrl = 'http://127.0.0.1:5174'
try {
	$health = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 2
	if ($health.status -eq 'ok') {
		Write-Host 'A Ponte Neuria já está a correr em http://127.0.0.1:5174'
		exit 0
	}
} catch {
}

$listener = Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
	throw 'A porta 5174 já está ocupada por outro programa. Fecha esse programa ou configura outra porta.'
}

$runDir = Join-Path $root 'run'
New-Item -ItemType Directory -Path $runDir -Force | Out-Null
$pidFile = Join-Path $runDir 'bridge.pid'
$outLog = Join-Path $runDir 'bridge.log'
$errorLog = Join-Path $runDir 'bridge-error.log'
$serverScript = Join-Path $root 'server\cloud-server-download.mjs'

$env:HOST = '127.0.0.1'
$env:PORT = '5174'
$process = Start-Process -FilePath $nodePath `
	-ArgumentList "`"$serverScript`"" `
	-WorkingDirectory $root `
	-WindowStyle Hidden `
	-PassThru `
	-RedirectStandardOutput $outLog `
	-RedirectStandardError $errorLog
Set-Content -Path $pidFile -Value $process.Id -NoNewline

$ready = $false
for ($attempt = 0; $attempt -lt 20; $attempt++) {
	Start-Sleep -Seconds 1
	$process.Refresh()
	if ($process.HasExited) { break }
	try {
		$health = Invoke-RestMethod -Uri "$baseUrl/health" -TimeoutSec 2
		if ($health.status -eq 'ok') {
			$ready = $true
			break
		}
	} catch {
	}
}

if (-not $ready) {
	if (-not $process.HasExited) {
		Stop-Process -Id $process.Id -Force
	}
	$details = ''
	if (Test-Path $errorLog) { $details = Get-Content $errorLog -Raw }
	if (-not $details -and (Test-Path $outLog)) { $details = Get-Content $outLog -Raw }
	throw "A ponte não iniciou. Consulta os registos em $runDir. $details"
}

$programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
$browserPaths = @(
	(Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
	(Join-Path $programFilesX86 'Google\Chrome\Application\chrome.exe'),
	(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
	(Join-Path $programFilesX86 'Microsoft\Edge\Application\msedge.exe'),
	(Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
if (-not ($browserPaths | Where-Object { $_ -and (Test-Path $_) })) {
	Write-Warning 'Chrome/Edge não detetado. Copilot pode funcionar, mas Gemini e ChatGPT Web precisam de Chrome ou Edge.'
}

Write-Host 'Ponte Neuria iniciada em segundo plano: http://127.0.0.1:5174'
Write-Host 'Já podes voltar ao site. Para desligar, executa Stop-Neuria-Bridge.bat.'
