using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using System.Windows.Forms;

internal static class Program
{
	private const string ResourceName = "NeuriaBridge.bridge-package.zip";
	private const string BridgeUrl = "http://127.0.0.1:5174";
	private const string StoppedMarker = "NEURIA_BRIDGE_STOPPED";
	private const string NotRunningMarker = "NEURIA_BRIDGE_NOT_RUNNING";

	private static string BridgeDirectory =>
		Path.Combine(
			Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
			"Neuria",
			"CloudBridge"
		);

	[STAThread]
	private static int Main()
	{
		ApplicationConfiguration.Initialize();
		using var mutex = new Mutex(true, @"Local\NeuriaCloudBridgeLauncher", out var isFirstInstance);
		if (!isFirstInstance)
		{
			MessageBox.Show(
				"A ponte já está a iniciar ou a parar. Aguarda alguns segundos.",
				"Ponte Neuria",
				MessageBoxButtons.OK,
				MessageBoxIcon.Information
			);
			return 0;
		}

		Application.Run(new BridgeProgressForm());
		mutex.ReleaseMutex();
		return 0;
	}

	internal static string ToggleBridge(IProgress<string> progress)
	{
		progress.Report("A procurar e parar uma instância antiga...");
		var stopOutput = RunEmbeddedStopScript();
		if (stopOutput.Contains(StoppedMarker, StringComparison.Ordinal))
		{
			progress.Report("A confirmar que a ponte antiga parou...");
			if (!WaitForBridgeState(expectedRunning: false, TimeSpan.FromSeconds(10)))
			{
				throw new InvalidOperationException(
					$"A ponte antiga continua a responder em {BridgeUrl} após o pedido para parar."
				);
			}

			return "Ponte antiga parada. Para iniciar a nova versão, abre novamente o Neuria-Bridge.exe.";
		}

		if (!stopOutput.Contains(NotRunningMarker, StringComparison.Ordinal))
		{
			throw new InvalidOperationException(
				string.IsNullOrWhiteSpace(stopOutput)
					? "Não foi possível determinar o estado da ponte."
					: stopOutput.Trim()
			);
		}

		progress.Report("A extrair os componentes da ponte...");
		ExtractBridgePackage();

		progress.Report("A iniciar a ponte em segundo plano...");
		var startScript = Path.Combine(BridgeDirectory, "Start-Neuria-Bridge.ps1");
		var startOutput = RunPowerShell(startScript, BridgeDirectory);

		progress.Report("Processo iniciado; a aguardar resposta da ponte...");
		WaitForBridgeStartup(TimeSpan.FromSeconds(30), startOutput);

		return $"Ponte iniciada em segundo plano.\n\nVolta ao site e clica em “Permitir & Ligar Ponte”. Para parar, abre novamente o Neuria-Bridge.exe.";
	}

	private static string RunEmbeddedStopScript()
	{
		var temporaryDirectory = Directory.CreateTempSubdirectory("neuria-bridge-stop-");
		try
		{
			using var stopScript = Assembly.GetExecutingAssembly().GetManifestResourceStream(
				"NeuriaBridge.stop-neuria-bridge.ps1"
			) ?? throw new InvalidOperationException("O script para parar versões antigas não está incluído.");
			var scriptPath = Path.Combine(temporaryDirectory.FullName, "Stop-Neuria-Bridge.ps1");
			using (var output = File.Create(scriptPath))
			{
				stopScript.CopyTo(output);
			}

			return RunPowerShell(scriptPath, temporaryDirectory.FullName);
		}
		finally
		{
			Directory.Delete(temporaryDirectory.FullName, recursive: true);
		}
	}

	private static void ExtractBridgePackage()
	{
		var assembly = Assembly.GetExecutingAssembly();
		using var package = assembly.GetManifestResourceStream(ResourceName)
			?? throw new InvalidOperationException("O pacote da ponte não está incluído neste executável.");
		using var archive = new ZipArchive(package, ZipArchiveMode.Read);
		Directory.CreateDirectory(BridgeDirectory);
		archive.ExtractToDirectory(BridgeDirectory, overwriteFiles: true);
	}

	private static bool IsBridgeHealthy()
	{
		try
		{
			using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
			var body = client.GetStringAsync($"{BridgeUrl}/health").GetAwaiter().GetResult();
			using var document = JsonDocument.Parse(body);
			return document.RootElement.TryGetProperty("status", out var status) &&
				status.ValueKind == JsonValueKind.String &&
				status.GetString() == "ok";
		}
		catch (HttpRequestException)
		{
			return false;
		}
		catch (TaskCanceledException)
		{
			return false;
		}
		catch (JsonException)
		{
			return false;
		}
	}

	private static bool WaitForBridgeState(bool expectedRunning, TimeSpan timeout)
	{
		var timer = Stopwatch.StartNew();
		do
		{
			if (IsBridgeHealthy() == expectedRunning)
			{
				return true;
			}
			Thread.Sleep(500);
		} while (timer.Elapsed < timeout);

		return false;
	}

	private static void WaitForBridgeStartup(TimeSpan timeout, string startOutput)
	{
		var timer = Stopwatch.StartNew();
		var pidFile = Path.Combine(BridgeDirectory, "run", "bridge.pid");
		do
		{
			if (IsBridgeHealthy())
			{
				return;
			}

			if (File.Exists(pidFile) &&
				int.TryParse(File.ReadAllText(pidFile).Trim(), out var processId))
			{
				try
				{
					using var process = Process.GetProcessById(processId);
					if (process.HasExited)
					{
						throw new InvalidOperationException(BuildStartupError(startOutput));
					}
				}
				catch (ArgumentException)
				{
					throw new InvalidOperationException(BuildStartupError(startOutput));
				}
			}

			Thread.Sleep(500);
		} while (timer.Elapsed < timeout);

		throw new TimeoutException(
			$"A ponte não respondeu em {BridgeUrl} após {timeout.TotalSeconds:0} segundos.\n{BuildStartupError(startOutput)}"
		);
	}

	private static string BuildStartupError(string startOutput)
	{
		var runDirectory = Path.Combine(BridgeDirectory, "run");
		var errorLog = Path.Combine(runDirectory, "bridge-error.log");
		var outputLog = Path.Combine(runDirectory, "bridge.log");
		var details = File.Exists(errorLog)
			? string.Join(Environment.NewLine, File.ReadLines(errorLog).TakeLast(40))
			: string.Empty;
		if (string.IsNullOrWhiteSpace(details) && File.Exists(outputLog))
		{
			details = string.Join(Environment.NewLine, File.ReadLines(outputLog).TakeLast(40));
		}

		return string.IsNullOrWhiteSpace(details)
			? $"A ponte não iniciou. Saída do launcher:\n{startOutput.Trim()}"
			: $"Registo de arranque da ponte:\n{details}";
	}

	private static string RunPowerShell(string scriptPath, string workingDirectory)
	{
		if (!File.Exists(scriptPath))
		{
			throw new FileNotFoundException("Não foi encontrado o script da ponte.", scriptPath);
		}

		var systemDirectory = Environment.GetFolderPath(Environment.SpecialFolder.System);
		var powershellPath = Path.Combine(systemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
		var startInfo = new ProcessStartInfo
		{
			FileName = powershellPath,
			WorkingDirectory = workingDirectory,
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true,
			RedirectStandardError = true
		};
		startInfo.ArgumentList.Add("-NoProfile");
		startInfo.ArgumentList.Add("-NonInteractive");
		startInfo.ArgumentList.Add("-ExecutionPolicy");
		startInfo.ArgumentList.Add("Bypass");
		startInfo.ArgumentList.Add("-File");
		startInfo.ArgumentList.Add(scriptPath);

		using var process =
			Process.Start(startInfo) ?? throw new InvalidOperationException("O PowerShell não iniciou.");
		var outputTask = process.StandardOutput.ReadToEndAsync();
		var errorTask = process.StandardError.ReadToEndAsync();
		if (!process.WaitForExit(45_000))
		{
			process.Kill(entireProcessTree: true);
			throw new TimeoutException("O comando da ponte excedeu o tempo limite de 45 segundos.");
		}

		process.WaitForExit();
		var output = outputTask.GetAwaiter().GetResult();
		var errors = errorTask.GetAwaiter().GetResult();
		if (process.ExitCode != 0)
		{
			var details = string.Join(
				Environment.NewLine,
				new[] { output.Trim(), errors.Trim() }.Where(value => value.Length > 0)
			);
			throw new InvalidOperationException(
				string.IsNullOrWhiteSpace(details)
					? $"O script da ponte terminou com o código {process.ExitCode}."
					: details
			);
		}

		return string.Join(Environment.NewLine, output, errors);
	}
}
