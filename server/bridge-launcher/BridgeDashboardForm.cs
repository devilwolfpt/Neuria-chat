using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal sealed class BridgeDashboardForm : Form
{
	private static readonly Color BackgroundColor = Color.FromArgb(12, 18, 31);
	private static readonly Color CardColor = Color.FromArgb(22, 31, 48);
	private static readonly Color AccentColor = Color.FromArgb(124, 92, 255);
	private static readonly Color MutedColor = Color.FromArgb(155, 169, 190);

	private readonly bool _startHidden;
	private readonly Label _status = new();
	private readonly Label _details = new();
	private readonly ToolStripMenuItem _trayStatus = new();
	private readonly ToolStripMenuItem _toggleTrayItem = new("Iniciar ponte");
	private readonly CheckBox _startupCheckBox = new();
	private readonly Button _startButton;
	private readonly Button _stopButton;
	private readonly NotifyIcon _trayIcon;
	private readonly ToolStripMenuItem _startupTrayItem = new("Iniciar com o Windows")
	{
		CheckOnClick = true
	};
	private readonly Icon _trayImage = CreateTrayImage();
	private readonly System.Windows.Forms.Timer _healthTimer = new() { Interval = 3000 };
	private bool _bridgeRunning;
	private bool _operationBusy;
	private bool _healthCheckRunning;
	private bool _allowExit;

	public BridgeDashboardForm(bool startHidden)
	{
		_startHidden = startHidden;
		Text = "Neuria Bridge";
		ClientSize = new Size(560, 490);
		MinimumSize = new Size(560, 490);
		MaximumSize = new Size(560, 490);
		StartPosition = FormStartPosition.CenterScreen;
		BackColor = BackgroundColor;
		ForeColor = Color.White;
		Font = new Font("Segoe UI", 9F);
		FormBorderStyle = FormBorderStyle.FixedSingle;
		MaximizeBox = false;
		AutoScaleMode = AutoScaleMode.Dpi;
		Icon = _trayImage;

		_startButton = CreateButton("Iniciar ponte", AccentColor, Color.White, 142);
		_stopButton = CreateButton("Parar ponte", Color.FromArgb(48, 61, 82), Color.White, 142);
		_startButton.Click += async (_, _) => await RunBridgeActionAsync(start: true);
		_stopButton.Click += async (_, _) => await RunBridgeActionAsync(start: false);

		_startupCheckBox.Text = "Iniciar a ponte quando o Windows arranca";
		_startupCheckBox.AutoSize = true;
		_startupCheckBox.ForeColor = MutedColor;
		_startupCheckBox.Checked = Program.IsStartupEnabled();
		_startupCheckBox.CheckedChanged += OnStartupPreferenceChanged;

		BuildLayout();
		_trayIcon = CreateTrayIcon();
		_healthTimer.Tick += async (_, _) => await RefreshBridgeStatusAsync();
		_healthTimer.Start();
		Shown += OnShown;
		FormClosing += OnFormClosing;
		FormClosed += (_, _) =>
		{
			_healthTimer.Stop();
			_trayIcon.Visible = false;
			_trayIcon.Dispose();
			_trayImage.Dispose();
		};
	}

	private void BuildLayout()
	{
		var layout = new TableLayoutPanel
		{
			Dock = DockStyle.Fill,
			ColumnCount = 1,
			RowCount = 6,
			Padding = new Padding(24, 18, 24, 18),
			BackColor = BackgroundColor
		};
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 72));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 86));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 62));
		layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));

		var header = new Panel { Dock = DockStyle.Fill };
		header.Controls.Add(new Label
		{
			Text = "Neuria Bridge",
			Font = new Font("Segoe UI Semibold", 21F, FontStyle.Bold),
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(0, 0)
		});
		header.Controls.Add(new Label
		{
			Text = "A tua IA local, sempre à mão.",
			Font = new Font("Segoe UI", 9F),
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(2, 42)
		});

		var statusCard = CreateCard();
		statusCard.Controls.Add(new Label
		{
			Text = "ESTADO DA PONTE",
			Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(16, 11)
		});
		_status.Text = "A verificar...";
		_status.Font = new Font("Segoe UI Semibold", 12F, FontStyle.Bold);
		_status.AutoSize = true;
		_status.Location = new Point(16, 32);
		statusCard.Controls.Add(_status);
		_details.Text = "A ponte responde apenas neste computador.";
		_details.ForeColor = MutedColor;
		_details.AutoEllipsis = true;
		_details.AutoSize = false;
		_details.SetBounds(196, 33, 300, 28);
		statusCard.Controls.Add(_details);

		var buttons = new FlowLayoutPanel
		{
			Dock = DockStyle.Fill,
			FlowDirection = FlowDirection.LeftToRight,
			WrapContents = false,
			Padding = Padding.Empty,
			BackColor = BackgroundColor
		};
		buttons.Controls.Add(_startButton);
		buttons.Controls.Add(_stopButton);

		var siteCard = CreateCard();
		siteCard.Controls.Add(new Label
		{
			Text = "LIGA-TE À NEURIA",
			Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(16, 12)
		});
		siteCard.Controls.Add(new Label
		{
			Text = "Abre o chat sem digitalizar ou copiar links.",
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(16, 35)
		});
		var openSite = CreateButton("Abrir Neuria Chat", AccentColor, Color.White, 168);
		openSite.SetBounds(16, 61, 168, 36);
		openSite.Click += (_, _) => OpenWebsite();
		siteCard.Controls.Add(openSite);
		var copyLink = CreateButton("Copiar link", Color.FromArgb(48, 61, 82), Color.White, 120);
		copyLink.SetBounds(194, 61, 120, 36);
		copyLink.Click += (_, _) => CopyWebsiteLink();
		siteCard.Controls.Add(copyLink);

		var footer = new FlowLayoutPanel
		{
			Dock = DockStyle.Fill,
			FlowDirection = FlowDirection.RightToLeft,
			WrapContents = false,
			Padding = Padding.Empty,
			BackColor = BackgroundColor
		};
		var exitButton = CreateButton("Sair e parar", Color.FromArgb(48, 61, 82), Color.White, 126);
		exitButton.Click += async (_, _) => await ExitAndStopAsync();
		var hideButton = CreateButton("Fechar janela", BackgroundColor, MutedColor, 126);
		hideButton.Click += (_, _) => HideToTray();
		footer.Controls.Add(exitButton);
		footer.Controls.Add(hideButton);

		layout.Controls.Add(header, 0, 0);
		layout.Controls.Add(statusCard, 0, 1);
		layout.Controls.Add(buttons, 0, 2);
		layout.Controls.Add(siteCard, 0, 3);
		layout.Controls.Add(_startupCheckBox, 0, 4);
		layout.Controls.Add(footer, 0, 5);
		Controls.Add(layout);
	}

	private static Panel CreateCard() => new()
	{
		Dock = DockStyle.Fill,
		BackColor = CardColor,
		Margin = new Padding(0, 0, 0, 8)
	};

	private static Button CreateButton(string text, Color backColor, Color foreColor, int width) => new()
	{
		Text = text,
		Width = width,
		Height = 44,
		BackColor = backColor,
		ForeColor = foreColor,
		FlatStyle = FlatStyle.Flat,
		FlatAppearance = { BorderSize = 0 },
		Font = new Font("Segoe UI Semibold", 9F, FontStyle.Bold),
		Cursor = Cursors.Hand,
		Margin = new Padding(0, 0, 10, 0)
	};

	private NotifyIcon CreateTrayIcon()
	{
		var menu = new ContextMenuStrip();
		var openItem = new ToolStripMenuItem("Abrir Neuria Bridge");
		openItem.Click += (_, _) => ShowWindow();
		_trayStatus.Text = "Estado: a verificar...";
		_trayStatus.Enabled = false;
		_toggleTrayItem.Click += async (_, _) => await RunBridgeActionAsync(start: !_bridgeRunning);
		var websiteItem = new ToolStripMenuItem("Abrir Neuria Chat");
		websiteItem.Click += (_, _) => OpenWebsite();
		_startupTrayItem.Checked = Program.IsStartupEnabled();
		_startupTrayItem.Click += (_, _) =>
		{
			_startupCheckBox.Checked = _startupTrayItem.Checked;
		};
		var exitItem = new ToolStripMenuItem("Sair e parar a ponte");
		exitItem.Click += async (_, _) => await ExitAndStopAsync();
		menu.Items.Add(openItem);
		menu.Items.Add(_trayStatus);
		menu.Items.Add(new ToolStripSeparator());
		menu.Items.Add(_toggleTrayItem);
		menu.Items.Add(websiteItem);
		menu.Items.Add(_startupTrayItem);
		menu.Items.Add(new ToolStripSeparator());
		menu.Items.Add(exitItem);

		var icon = new NotifyIcon
		{
			Icon = _trayImage,
			Text = "Neuria Bridge",
			ContextMenuStrip = menu,
			Visible = true
		};
		icon.DoubleClick += (_, _) => ShowWindow();
		return icon;
	}

	private static Icon CreateTrayImage()
	{
		using var bitmap = new Bitmap(32, 32);
		using (var graphics = Graphics.FromImage(bitmap))
		using (var background = new SolidBrush(AccentColor))
		using (var foreground = new SolidBrush(Color.White))
		using (var font = new Font("Segoe UI", 18F, FontStyle.Bold, GraphicsUnit.Pixel))
		using (var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
		{
			graphics.SmoothingMode = SmoothingMode.AntiAlias;
			graphics.Clear(Color.Transparent);
			graphics.FillEllipse(background, 1, 1, 30, 30);
			graphics.DrawString("N", font, foreground, new RectangleF(0, -1, 32, 32), format);
		}

		var nativeIcon = bitmap.GetHicon();
		try
		{
			return (Icon)Icon.FromHandle(nativeIcon).Clone();
		}
		finally
		{
			DestroyIcon(nativeIcon);
		}
	}

	[DllImport("user32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool DestroyIcon(IntPtr handle);

	private void OnShown(object? sender, EventArgs args)
	{
		if (_startHidden)
		{
			BeginInvoke(Hide);
		}
		_ = RunBridgeActionAsync(start: true);
	}

	private async Task RunBridgeActionAsync(bool start)
	{
		if (_operationBusy)
		{
			return;
		}

		_operationBusy = true;
		UpdateControls();
		_details.Text = start ? "A iniciar a ponte..." : "A parar a ponte...";
		var progress = new Progress<string>(message => _details.Text = message);
		try
		{
			var result = await Task.Run(() =>
				start ? Program.StartBridge(progress) : Program.StopBridge(progress)
			);
			_details.Text = result;
			await RefreshBridgeStatusAsync();
		}
		catch (Exception error)
		{
			_details.Text = error.Message;
			MessageBox.Show(this, error.Message, "Ponte Neuria", MessageBoxButtons.OK, MessageBoxIcon.Error);
		}
		finally
		{
			_operationBusy = false;
			UpdateControls();
			await RefreshBridgeStatusAsync();
		}
	}

	private async Task RefreshBridgeStatusAsync()
	{
		if (_operationBusy || _healthCheckRunning || IsDisposed)
		{
			return;
		}

		_healthCheckRunning = true;
		try
		{
			SetBridgeState(await Task.Run(Program.IsBridgeHealthy));
		}
		finally
		{
			_healthCheckRunning = false;
		}
	}

	private void SetBridgeState(bool running)
	{
		_bridgeRunning = running;
		_status.Text = running ? "●  Ligada" : "●  Desligada";
		_status.ForeColor = running ? Color.FromArgb(80, 220, 160) : Color.FromArgb(255, 190, 90);
		_trayStatus.Text = running ? "Estado: ligada" : "Estado: desligada";
		_trayIcon.Text = running ? "Neuria Bridge: ligada" : "Neuria Bridge: desligada";
		_toggleTrayItem.Text = running ? "Parar ponte" : "Iniciar ponte";
		UpdateControls();
	}

	private void UpdateControls()
	{
		_startButton.Enabled = !_operationBusy && !_bridgeRunning;
		_stopButton.Enabled = !_operationBusy && _bridgeRunning;
		_toggleTrayItem.Enabled = !_operationBusy;
	}

	private void OnStartupPreferenceChanged(object? sender, EventArgs args)
	{
		try
		{
			Program.SetStartupEnabled(_startupCheckBox.Checked);
			_startupTrayItem.Checked = _startupCheckBox.Checked;
		}
		catch (Exception error)
		{
			MessageBox.Show(this, error.Message, "Arranque do Windows", MessageBoxButtons.OK, MessageBoxIcon.Error);
			_startupCheckBox.CheckedChanged -= OnStartupPreferenceChanged;
			_startupCheckBox.Checked = Program.IsStartupEnabled();
			_startupTrayItem.Checked = _startupCheckBox.Checked;
			_startupCheckBox.CheckedChanged += OnStartupPreferenceChanged;
		}
	}

	private void OpenWebsite()
	{
		try
		{
			Process.Start(new ProcessStartInfo(Program.WebsiteUrl) { UseShellExecute = true });
		}
		catch (Exception error)
		{
			_details.Text = $"Não foi possível abrir o site: {error.Message}";
			ShowWindow();
		}
	}

	private void CopyWebsiteLink()
	{
		try
		{
			Clipboard.SetText(Program.WebsiteUrl);
			_details.Text = "Link da Neuria Chat copiado.";
		}
		catch (Exception error)
		{
			_details.Text = $"Não foi possível copiar o link: {error.Message}";
		}
	}

	private async Task ExitAndStopAsync()
	{
		if (_operationBusy)
		{
			return;
		}

		try
		{
			await RunBridgeActionAsync(start: false);
			if (_bridgeRunning)
			{
				return;
			}
			_allowExit = true;
			Close();
		}
		catch (Exception error)
		{
			MessageBox.Show(this, error.Message, "Ponte Neuria", MessageBoxButtons.OK, MessageBoxIcon.Error);
		}
	}

	private void HideToTray()
	{
		Hide();
		_trayIcon.BalloonTipTitle = "Neuria Bridge";
		_trayIcon.BalloonTipText = "A ponte continua disponível na área de notificação.";
		_trayIcon.ShowBalloonTip(1800);
	}

	private void ShowWindow()
	{
		Show();
		WindowState = FormWindowState.Normal;
		Activate();
	}

	private void OnFormClosing(object? sender, FormClosingEventArgs args)
	{
		if (!_allowExit && args.CloseReason == CloseReason.UserClosing)
		{
			args.Cancel = true;
			HideToTray();
		}
	}
}
