$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pidFile = Join-Path $root 'run\bridge.pid'

if (-not (Test-Path $pidFile)) {
	Write-Host 'Não há uma ponte iniciada por este pacote.'
	exit 0
}

$bridgePid = 0
if (-not [int]::TryParse((Get-Content $pidFile -Raw).Trim(), [ref]$bridgePid)) {
	throw 'O ficheiro de estado da ponte está inválido; não foi terminado nenhum processo.'
}

$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $bridgePid" -ErrorAction SilentlyContinue
if (-not $processInfo) {
	Remove-Item -LiteralPath $pidFile
	Write-Host 'A ponte já estava parada.'
	exit 0
}

$expectedScript = Join-Path $root 'server\cloud-server-download.mjs'
if (-not $processInfo.CommandLine -or -not $processInfo.CommandLine.Contains($expectedScript)) {
	throw 'O PID guardado já não corresponde ao processo da Ponte Neuria; não foi terminado nenhum processo.'
}

Stop-Process -Id $bridgePid -Force
Remove-Item -LiteralPath $pidFile
Write-Host 'Ponte Neuria parada.'
