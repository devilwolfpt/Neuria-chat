using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

internal static class Program
{
	private const string ResourceName = "NeuriaBridge.bridge-package.zip";
	private const string BridgeUrl = "http://127.0.0.1:5174";
	private const uint InformationIcon = 0x40;
	private const uint ErrorIcon = 0x10;

	private static string BridgeDirectory =>
		Path.Combine(
			Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
			"Neuria",
			"CloudBridge"
		);

	[STAThread]
	private static int Main()
	{
		using var mutex = new Mutex(true, @"Local\NeuriaCloudBridgeLauncher", out var isFirstInstance);
		if (!isFirstInstance)
		{
			ShowMessage("A ponte já está a iniciar ou a parar. Aguarda alguns segundos.", InformationIcon);
			return 0;
		}

		try
		{
			return ToggleBridge();
		}
		catch (Exception error)
		{
			ShowMessage($"Não foi possível controlar a Ponte Neuria.\n\n{error.Message}", ErrorIcon);
			return 1;
		}
	}

	private static int ToggleBridge()
	{
		var pidFile = Path.Combine(BridgeDirectory, "run", "bridge.pid");
		if (IsBridgeHealthy())
		{
			if (!File.Exists(pidFile))
			{
				ShowMessage(
					$"Já existe uma ponte ativa em {BridgeUrl}, iniciada por outro programa.",
					InformationIcon
				);
				return 0;
			}

			var stopOutput = RunPowerShell("Stop-Neuria-Bridge.ps1");
			if (!WaitForBridgeState(expectedRunning: false, TimeSpan.FromSeconds(10)))
			{
				throw new InvalidOperationException($"A ponte continua ativa em {BridgeUrl} após o pedido para parar.");
			}
			ShowMessage(
				string.IsNullOrWhiteSpace(stopOutput) ? "Ponte Neuria parada." : stopOutput.Trim(),
				InformationIcon
			);
			return 0;
		}

		ExtractBridgePackage();
		var startOutput = RunPowerShell("Start-Neuria-Bridge.ps1");
		if (!WaitForBridgeState(expectedRunning: true, TimeSpan.FromSeconds(5)))
		{
			var errorLog = Path.Combine(BridgeDirectory, "run", "bridge-error.log");
			var details = File.Exists(errorLog) ? File.ReadAllText(errorLog).Trim() : string.Empty;
			throw new InvalidOperationException(
				string.IsNullOrWhiteSpace(details)
					? $"A ponte não respondeu em {BridgeUrl}.\n{startOutput.Trim()}"
					: $"A ponte não iniciou. Detalhes:\n{details}"
			);
		}

		ShowMessage(
			$"Ponte Neuria iniciada em segundo plano.\n\nVolta ao site e clica em “Permitir & Ligar Ponte”. Para parar, abre novamente o Neuria-Bridge.exe.",
			InformationIcon
		);
		return 0;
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

	private static string RunPowerShell(string scriptName)
	{
		var scriptPath = Path.Combine(BridgeDirectory, scriptName);
		if (!File.Exists(scriptPath))
		{
			throw new FileNotFoundException($"Não foi encontrado o script da ponte: {scriptName}.");
		}

		var systemDirectory = Environment.GetFolderPath(Environment.SpecialFolder.System);
		var powershellPath = Path.Combine(systemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
		var startInfo = new ProcessStartInfo
		{
			FileName = powershellPath,
			WorkingDirectory = BridgeDirectory,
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
			var details = string.Join(Environment.NewLine, new[] { output.Trim(), errors.Trim() }.Where(s => s.Length > 0));
			throw new InvalidOperationException(
				string.IsNullOrWhiteSpace(details)
					? $"O script da ponte terminou com o código {process.ExitCode}."
					: details
			);
		}

		return output;
	}

	private static void ShowMessage(string message, uint icon) =>
		MessageBox(IntPtr.Zero, message, "Ponte Neuria", icon);

	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	private static extern int MessageBox(IntPtr window, string text, string caption, uint type);
}
