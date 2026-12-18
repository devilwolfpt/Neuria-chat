using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using Microsoft.Win32;
using System.Windows.Forms;

internal static class Program
{
	private const string ResourceName = "NeuriaBridge.bridge-package.zip";
	internal const string BridgeUrl = "http://127.0.0.1:5174";
	internal const string WebsiteUrl = "https://devilwolfpt.github.io/Neuria-chat/";
	private const string StoppedMarker = "NEURIA_BRIDGE_STOPPED";
	private const string NotRunningMarker = "NEURIA_BRIDGE_NOT_RUNNING";
	private const string StartupValueName = "NeuriaBridge";
	private const string ActivationEventName = @"Local\NeuriaCloudBridgeActivate";

	internal static string BridgeDirectory =>
		Path.Combine(
			Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
			"Neuria",
			"CloudBridge"
		);
	private static string InstalledLauncherPath => Path.Combine(BridgeDirectory, "Neuria-Bridge.exe");

	[STAThread]
	private static int Main(string[] args)
	{
		ApplicationConfiguration.Initialize();
		using var activationSignal = new EventWaitHandle(false, EventResetMode.AutoReset, ActivationEventName);
		using var mutex = new Mutex(true, @"Local\NeuriaCloudBridgeLauncher", out var isFirstInstance);
		if (!isFirstInstance)
		{
			activationSignal.Set();
			return 0;
		}

		CancellationTokenSource? activationCancellation = null;
		Task? activationListener = null;
		try
		{
			InstallLauncher();
			EnsureDefaultStartupPreference();
			using var form = new BridgeMainForm(args.Contains("--background", StringComparer.OrdinalIgnoreCase));
			_ = form.Handle;
			activationCancellation = new CancellationTokenSource();
			activationListener = Task.Run(() =>
			{
				var waitHandles = new WaitHandle[] { activationSignal, activationCancellation.Token.WaitHandle };
				while (WaitHandle.WaitAny(waitHandles) == 0)
				{
					try
					{
						form.BeginInvoke(form.ActivateFromSecondLaunch);
					}
					catch (InvalidOperationException) when (form.IsDisposed || activationCancellation.IsCancellationRequested)
					{
						return;
					}
				}
			});
			Application.Run(form);
			return 0;
		}
		catch (Exception error)
		{
			MessageBox.Show(error.Message, "Ponte Neuria", MessageBoxButtons.OK, MessageBoxIcon.Error);
			return 1;
		}
		finally
		{
			activationCancellation?.Cancel();
			activationListener?.GetAwaiter().GetResult();
			activationCancellation?.Dispose();
			mutex.ReleaseMutex();
		}
	}

	internal static bool IsStartupEnabled()
	{
		using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
		return key?.GetValue(StartupValueName) is string;
	}

	internal static void SetStartupEnabled(bool enabled)
	{
		using var preferences = Registry.CurrentUser.CreateSubKey(@"Software\Neuria\CloudBridge");
		preferences.SetValue("StartWithWindows", enabled ? 1 : 0, RegistryValueKind.DWord);

		using var startup = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run");
		if (enabled)
		{
			startup.SetValue(StartupValueName, $"\"{InstalledLauncherPath}\" --background", RegistryValueKind.String);
		}
		else
		{
			startup.DeleteValue(StartupValueName, throwOnMissingValue: false);
		}
	}

	private static void EnsureDefaultStartupPreference()
	{
		using var preferences = Registry.CurrentUser.CreateSubKey(@"Software\Neuria\CloudBridge");
		if (preferences.GetValue("StartWithWindows") is null)
		{
			SetStartupEnabled(true);
			return;
		}

		SetStartupEnabled(Convert.ToInt32(preferences.GetValue("StartWithWindows")) == 1);
	}

	private static void InstallLauncher()
	{
		var currentPath = Environment.ProcessPath
			?? throw new InvalidOperationException("Não foi possível determinar o caminho da aplicação.");
		Directory.CreateDirectory(BridgeDirectory);
		if (!string.Equals(Path.GetFullPath(currentPath), Path.GetFullPath(InstalledLauncherPath), StringComparison.OrdinalIgnoreCase))
		{
			File.Copy(currentPath, InstalledLauncherPath, overwrite: true);
		}
	}

	internal static string StartBridge(IProgress<string> progress)
	{
		if (IsBridgeHealthy())
		{
			return "Ponte ativa e pronta para ligação.";
		}

		progress.Report("A extrair os componentes da ponte...");
		ExtractBridgePackage();

		progress.Report("A iniciar a ponte em segundo plano...");
		var startScript = Path.Combine(BridgeDirectory, "Start-Neuria-Bridge.ps1");
		var startOutput = RunPowerShell(startScript, BridgeDirectory);

		progress.Report("Processo iniciado; a aguardar resposta da ponte...");
		WaitForBridgeStartup(TimeSpan.FromSeconds(30), startOutput);

		return $"Ponte ativa em {BridgeUrl}.";
	}

	internal static string StopBridge(IProgress<string> progress)
	{
		progress.Report("A parar a ponte...");
		var stopOutput = RunEmbeddedStopScript();
		if (stopOutput.Contains(NotRunningMarker, StringComparison.Ordinal))
		{
			return "A ponte já estava parada.";
		}
		if (!stopOutput.Contains(StoppedMarker, StringComparison.Ordinal))
		{
			throw new InvalidOperationException(
				string.IsNullOrWhiteSpace(stopOutput)
					? "Não foi possível determinar o estado da ponte."
					: stopOutput.Trim()
			);
		}
		if (!WaitForBridgeState(expectedRunning: false, TimeSpan.FromSeconds(10)))
		{
			throw new InvalidOperationException(
				$"A ponte continua a responder em {BridgeUrl} após o pedido para parar."
			);
		}

		return "Ponte parada.";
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

	internal static bool IsBridgeHealthy()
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
