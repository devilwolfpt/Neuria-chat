$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$pidFile = Join-Path $root 'run\bridge.pid'
$pidFiles = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$bridgePids = [System.Collections.Generic.HashSet[int]]::new()
$otherListenerPids = [System.Collections.Generic.HashSet[int]]::new()
[void]$pidFiles.Add($pidFile)
if ($env:LOCALAPPDATA) {
	[void]$pidFiles.Add((Join-Path $env:LOCALAPPDATA 'Neuria\CloudBridge\run\bridge.pid'))
}

function Test-NeuriaBridgeProcess($processInfo) {
	$executableName = [IO.Path]::GetFileName([string]$processInfo.ExecutablePath)
	$commandLine = [string]$processInfo.CommandLine
	return $executableName -ieq 'node.exe' -and $commandLine -match '(?i)cloud-server-download\.mjs'
}

foreach ($stateFile in $pidFiles) {
	if (-not (Test-Path -LiteralPath $stateFile)) { continue }

	$bridgePid = 0
	if (-not [int]::TryParse((Get-Content -LiteralPath $stateFile -Raw).Trim(), [ref]$bridgePid)) {
		throw "O ficheiro de estado da ponte está inválido: $stateFile"
	}

	$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $bridgePid" -ErrorAction SilentlyContinue
	if ($processInfo) {
		if (-not (Test-NeuriaBridgeProcess $processInfo)) {
			throw 'O PID guardado já não corresponde à ponte; não foi terminado nenhum processo.'
		}
		[void]$bridgePids.Add($bridgePid)
	} else {
		Remove-Item -LiteralPath $stateFile
	}
}

$listeners = @(Get-NetTCPConnection -LocalPort 5174 -State Listen -ErrorAction SilentlyContinue)
foreach ($listener in $listeners) {
	$listenerPid = [int]$listener.OwningProcess
	$processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $listenerPid" -ErrorAction SilentlyContinue
	if ($processInfo -and (Test-NeuriaBridgeProcess $processInfo)) {
		[void]$bridgePids.Add($listenerPid)
	} else {
		[void]$otherListenerPids.Add($listenerPid)
	}
}

if ($otherListenerPids.Count -gt 0) {
	$pids = ($otherListenerPids | ForEach-Object { $_ }) -join ', '
	throw "A porta 5174 está ocupada por outro processo (PID $pids); não foi terminado nenhum processo."
}

if ($bridgePids.Count -eq 0) {
	Write-Output 'NEURIA_BRIDGE_NOT_RUNNING'
	exit 0
}

foreach ($bridgePid in $bridgePids) {
	Stop-Process -Id $bridgePid -Force
}

foreach ($stateFile in $pidFiles) {
	if (Test-Path -LiteralPath $stateFile) {
		Remove-Item -LiteralPath $stateFile
	}
}

for ($attempt = 0; $attempt -lt 20; $attempt++) {
	$remaining = @(
		foreach ($bridgePid in $bridgePids) {
			Get-CimInstance Win32_Process -Filter "ProcessId = $bridgePid" -ErrorAction SilentlyContinue
		}
	)
	if ($remaining.Count -eq 0) { break }
	Start-Sleep -Milliseconds 250
}

if ($remaining.Count -gt 0) {
	throw 'A ponte recebeu o pedido para parar, mas o processo continua ativo.'
}

Write-Output 'NEURIA_BRIDGE_STOPPED'
