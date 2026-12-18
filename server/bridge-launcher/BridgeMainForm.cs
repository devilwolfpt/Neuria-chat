using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;

internal sealed class BridgeMainForm : Form
{
	private static readonly Color BackgroundColor = Color.FromArgb(31, 32, 34);
	private static readonly Color SidebarColor = Color.FromArgb(25, 27, 29);
	private static readonly Color CardColor = Color.FromArgb(45, 47, 50);
	private static readonly Color SelectedColor = Color.FromArgb(53, 55, 58);
	private static readonly Color AccentColor = Color.FromArgb(196, 123, 214);
	private static readonly Color MutedColor = Color.FromArgb(177, 181, 187);
	private const string OverviewPage = "Visão geral";

	private readonly bool _startHidden;
	private readonly Label _status = new();
	private readonly Label _details = new();
	private Label? _diagnosticStatus;
	private readonly Label _topStatus = new();
	private readonly Label _modelsSummary = new();
	private readonly ToolStripMenuItem _trayStatus = new();
	private readonly ToolStripMenuItem _trayAddress = new();
	private readonly ToolStripMenuItem _trayModelStatus = new();
	private readonly ToolStripMenuItem _toggleTrayItem = new("Iniciar ponte");
	private readonly ToolStripMenuItem _startupTrayItem = new("Iniciar com o Windows")
	{
		CheckOnClick = true
	};
	private readonly CheckBox _startupCheckBox = new();
	private readonly Button _startButton;
	private readonly Button _stopButton;
	private readonly NotifyIcon _trayIcon;
	private readonly ContextMenuStrip _trayMenu;
	private readonly System.Windows.Forms.Timer _healthTimer = new() { Interval = 3000 };
	private readonly Icon _trayImage = CreateTrayImage();
	private readonly Panel _contentPanel = new();
	private readonly Dictionary<string, Button> _navigationButtons = [];
	private FlowLayoutPanel _pageContent = new();
	private bool _bridgeRunning;
	private bool _operationBusy;
	private bool _healthCheckRunning;
	private bool _modelSummaryLoading;
	private bool _modelCountLoaded;
	private bool _allowExit;
	private bool _activatedFromSecondLaunch;
	private string _activePage = OverviewPage;
	private string _modelCountText = "Os modelos cloud aparecem aqui quando a ponte está ligada.";

	public BridgeMainForm(bool startHidden)
	{
		_startHidden = startHidden;
		Text = "Neuria Bridge";
		ClientSize = new Size(1080, 720);
		MinimumSize = new Size(860, 580);
		StartPosition = FormStartPosition.CenterScreen;
		BackColor = BackgroundColor;
		ForeColor = Color.White;
		Font = new Font("Segoe UI", 9F);
		Icon = _trayImage;
		AutoScaleMode = AutoScaleMode.Dpi;

		_startButton = CreateButton("Iniciar ponte", AccentColor, Color.FromArgb(28, 24, 31), 144);
		_stopButton = CreateButton("Parar ponte", SelectedColor, Color.White, 144);
		_startButton.Click += async (_, _) => await RunBridgeActionAsync(start: true);
		_stopButton.Click += async (_, _) => await RunBridgeActionAsync(start: false);

		_startupCheckBox.Text = "Iniciar a ponte quando o Windows arranca";
		_startupCheckBox.AutoSize = true;
		_startupCheckBox.ForeColor = Color.White;
		_startupCheckBox.Checked = Program.IsStartupEnabled();
		_startupCheckBox.CheckedChanged += OnStartupPreferenceChanged;

		BuildLayout();
		_trayMenu = CreateTrayMenu();
		_trayIcon = new NotifyIcon
		{
			Icon = _trayImage,
			Text = "Neuria Bridge",
			ContextMenuStrip = _trayMenu,
			Visible = true
		};
		_trayIcon.MouseClick += OnTrayIconClick;

		_healthTimer.Tick += async (_, _) => await RefreshBridgeStatusAsync();
		_healthTimer.Start();
		Shown += OnShown;
		FormClosing += OnFormClosing;
		FormClosed += (_, _) =>
		{
			_healthTimer.Stop();
			_trayIcon.Visible = false;
			_trayIcon.Dispose();
			_trayMenu.Dispose();
			_trayImage.Dispose();
		};
	}

	private void BuildLayout()
	{
		var shell = new TableLayoutPanel
		{
			Dock = DockStyle.Fill,
			ColumnCount = 1,
			RowCount = 2,
			BackColor = BackgroundColor,
			Margin = Padding.Empty
		};
		shell.RowStyles.Add(new RowStyle(SizeType.Absolute, 64));
		shell.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

		var topBar = new Panel { Dock = DockStyle.Fill, BackColor = SidebarColor };
		var logo = new Label
		{
			Text = "✦",
			Font = new Font("Segoe UI Symbol", 18F, FontStyle.Bold),
			ForeColor = AccentColor,
			AutoSize = true,
			Location = new Point(20, 15)
		};
		topBar.Controls.Add(logo);
		topBar.Controls.Add(new Label
		{
			Text = "Neuria Bridge",
			Font = new Font("Segoe UI Semibold", 12F, FontStyle.Bold),
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(52, 21)
		});
		_topStatus.Text = "●  A verificar";
		_topStatus.ForeColor = MutedColor;
		_topStatus.AutoSize = true;
		_topStatus.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		_topStatus.Location = new Point(Width - 310, 23);
		topBar.Controls.Add(_topStatus);

		var openSite = CreateButton("Abrir Neuria Chat", AccentColor, Color.FromArgb(28, 24, 31), 168);
		openSite.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		openSite.SetBounds(Width - 208, 12, 168, 40);
		openSite.Click += (_, _) => OpenWebsite();
		topBar.Controls.Add(openSite);

		var workspace = new TableLayoutPanel
		{
			Dock = DockStyle.Fill,
			ColumnCount = 2,
			RowCount = 1,
			BackColor = BackgroundColor,
			Margin = Padding.Empty
		};
		workspace.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 224));
		workspace.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

		var sidebar = BuildSidebar();
		_contentPanel.Dock = DockStyle.Fill;
		_contentPanel.BackColor = BackgroundColor;
		workspace.Controls.Add(sidebar, 0, 0);
		workspace.Controls.Add(_contentPanel, 1, 0);
		shell.Controls.Add(topBar, 0, 0);
		shell.Controls.Add(workspace, 0, 1);
		Controls.Add(shell);
		ShowPage(OverviewPage);
	}

	private Panel BuildSidebar()
	{
		var sidebar = new Panel { Dock = DockStyle.Fill, BackColor = SidebarColor };
		sidebar.Controls.Add(new Label
		{
			Text = "WORKSPACE",
			Font = new Font("Segoe UI Semibold", 8F, FontStyle.Bold),
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(20, 25)
		});

		var navigation = new FlowLayoutPanel
		{
			Location = new Point(10, 55),
			Width = 204,
			Height = 250,
			FlowDirection = FlowDirection.TopDown,
			WrapContents = false,
			BackColor = SidebarColor
		};
		foreach (var page in new[] { OverviewPage, "Modelos cloud", "Definições", "Diagnóstico" })
		{
			var button = new Button
			{
				Text = $"   {page}",
				Width = 196,
				Height = 42,
				TextAlign = ContentAlignment.MiddleLeft,
				BackColor = SidebarColor,
				ForeColor = Color.White,
				FlatStyle = FlatStyle.Flat,
				FlatAppearance = { BorderSize = 0 },
				Font = new Font("Segoe UI", 9.5F),
				Cursor = Cursors.Hand,
				Margin = new Padding(0, 0, 0, 5)
			};
			button.Click += (_, _) => ShowPage(page);
			_navigationButtons.Add(page, button);
			navigation.Controls.Add(button);
		}
		sidebar.Controls.Add(navigation);

		var footer = new Panel
		{
			Dock = DockStyle.Bottom,
			Height = 64,
			BackColor = SidebarColor
		};
		footer.Controls.Add(new Label
		{
			Text = "Ponte local · 127.0.0.1:5174",
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(18, 20)
		});
		sidebar.Controls.Add(footer);
		return sidebar;
	}

	private void ShowPage(string page)
	{
		_activePage = page;
		DetachReusableControls();
		_contentPanel.Controls.Clear();
		_pageContent.Dispose();
		foreach (var (name, button) in _navigationButtons)
		{
			button.BackColor = name == page ? SelectedColor : SidebarColor;
			button.FlatAppearance.BorderColor = name == page ? AccentColor : SidebarColor;
		}

		_pageContent = new FlowLayoutPanel
		{
			Dock = DockStyle.Fill,
			FlowDirection = FlowDirection.TopDown,
			WrapContents = false,
			AutoScroll = true,
			Padding = new Padding(32, 28, 32, 24),
			BackColor = BackgroundColor
		};
		_pageContent.SizeChanged += (_, _) => ResizePageCards();
		_contentPanel.Controls.Add(_pageContent);

		switch (page)
		{
			case "Modelos cloud":
				BuildModelsPage();
				break;
			case "Definições":
				BuildSettingsPage();
				break;
			case "Diagnóstico":
				BuildDiagnosticsPage();
				break;
			default:
				BuildOverviewPage();
				break;
		}
	}

	private void BuildOverviewPage()
	{
		AddPageHeading("Visão geral", "Estado e controlos da tua ponte Neuria.");

		var statusCard = CreateCard(174);
		AddCardHeading(statusCard, "Estado da ponte", "A ponte liga as aplicações Neuria aos modelos disponíveis neste computador.");
		_status.Text = "●  A verificar...";
		_status.Font = new Font("Segoe UI Semibold", 16F, FontStyle.Bold);
		_status.ForeColor = MutedColor;
		_status.AutoSize = true;
		_status.Location = new Point(22, 79);
		statusCard.Controls.Add(_status);
		_details.Text = "A verificar a ligação local.";
		_details.ForeColor = MutedColor;
		_details.AutoEllipsis = true;
		_details.SetBounds(22, 116, 400, 24);
		_details.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
		statusCard.Controls.Add(_details);
		_startButton.SetBounds(440, 72, 144, 42);
		_startButton.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		_stopButton.SetBounds(594, 72, 144, 42);
		_stopButton.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		statusCard.Controls.Add(_startButton);
		statusCard.Controls.Add(_stopButton);
		_pageContent.Controls.Add(statusCard);

		var modelsCard = CreateCard(116);
		AddCardHeading(modelsCard, "Modelos cloud", "Modelos disponíveis através da ponte.");
		_modelsSummary.Text = _modelCountText;
		_modelsSummary.ForeColor = Color.White;
		_modelsSummary.AutoSize = true;
		_modelsSummary.Location = new Point(22, 70);
		modelsCard.Controls.Add(_modelsSummary);
		var viewModels = CreateButton("Ver modelos", SelectedColor, Color.White, 130);
		viewModels.SetBounds(608, 57, 130, 38);
		viewModels.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		viewModels.Click += (_, _) => ShowPage("Modelos cloud");
		modelsCard.Controls.Add(viewModels);
		_pageContent.Controls.Add(modelsCard);

		var siteCard = CreateCard(104);
		AddCardHeading(siteCard, "Neuria Chat", "Abre o site diretamente, sem ter de digitalizar ou escrever o link.");
		var openSite = CreateButton("Abrir Neuria Chat", AccentColor, Color.FromArgb(28, 24, 31), 168);
		openSite.SetBounds(22, 58, 168, 38);
		openSite.Click += (_, _) => OpenWebsite();
		siteCard.Controls.Add(openSite);
		_pageContent.Controls.Add(siteCard);
		ResizePageCards();
	}

	private void BuildModelsPage()
	{
		AddPageHeading("Modelos cloud", "Consulta os modelos que a ponte disponibiliza às aplicações.");
		var modelCard = CreateCard(460);
		AddCardHeading(modelCard, "Disponíveis", "A lista é atualizada a partir da ponte local.");
		var refresh = CreateButton("Atualizar", SelectedColor, Color.White, 112);
		refresh.SetBounds(626, 16, 112, 36);
		refresh.Anchor = AnchorStyles.Top | AnchorStyles.Right;
		modelCard.Controls.Add(refresh);
		var list = new FlowLayoutPanel
		{
			Location = new Point(20, 66),
			Size = new Size(720, 372),
			Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right,
			FlowDirection = FlowDirection.TopDown,
			WrapContents = false,
			AutoScroll = true,
			BackColor = CardColor
		};
		modelCard.Controls.Add(list);
		refresh.Click += async (_, _) => await LoadModelsAsync(list);
		_pageContent.Controls.Add(modelCard);
		_ = LoadModelsAsync(list);
		ResizePageCards();
	}

	private void BuildSettingsPage()
	{
		AddPageHeading("Definições", "Personaliza o arranque e o acesso à Neuria.");

		var startupCard = CreateCard(142);
		AddCardHeading(startupCard, "Arranque", "Mantém a ponte disponível quando inicias sessão no Windows.");
		_startupCheckBox.Location = new Point(22, 79);
		startupCard.Controls.Add(_startupCheckBox);
		_pageContent.Controls.Add(startupCard);

		var siteCard = CreateCard(150);
		AddCardHeading(siteCard, "Neuria Chat", "Acede ao site ou copia o endereço para partilhar.");
		var address = new Label
		{
			Text = Program.WebsiteUrl,
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(22, 72)
		};
		siteCard.Controls.Add(address);
		var openSite = CreateButton("Abrir site", AccentColor, Color.FromArgb(28, 24, 31), 120);
		openSite.SetBounds(22, 100, 120, 36);
		openSite.Click += (_, _) => OpenWebsite();
		siteCard.Controls.Add(openSite);
		var copy = CreateButton("Copiar endereço", SelectedColor, Color.White, 148);
		copy.SetBounds(154, 100, 148, 36);
		copy.Click += (_, _) => CopyWebsiteLink();
		siteCard.Controls.Add(copy);
		_pageContent.Controls.Add(siteCard);

		var localCard = CreateCard(102);
		AddCardHeading(localCard, "Ligação local", "A ponte aceita pedidos apenas deste computador.");
		var localAddress = new Label
		{
			Text = Program.BridgeUrl,
			ForeColor = AccentColor,
			AutoSize = true,
			Location = new Point(22, 69)
		};
		localCard.Controls.Add(localAddress);
		_pageContent.Controls.Add(localCard);
		ResizePageCards();
	}

	private void BuildDiagnosticsPage()
	{
		AddPageHeading("Diagnóstico", "Verifica a ligação e consulta os registos da ponte.");

		var statusCard = CreateCard(190);
		AddCardHeading(statusCard, "Estado atual", "Verificação automática a cada três segundos.");
		var statusCopy = new Label
		{
			Text = "●  " + (_bridgeRunning ? "Ponte ligada" : "Ponte desligada"),
			ForeColor = _bridgeRunning ? Color.FromArgb(97, 209, 147) : MutedColor,
			Font = new Font("Segoe UI Semibold", 14F, FontStyle.Bold),
			AutoSize = true,
			Location = new Point(22, 78)
		};
		_diagnosticStatus = statusCopy;
		statusCard.Controls.Add(statusCopy);
		var address = new Label
		{
			Text = Program.BridgeUrl,
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(22, 112)
		};
		statusCard.Controls.Add(address);
		var check = CreateButton("Verificar agora", SelectedColor, Color.White, 142);
		check.SetBounds(22, 145, 142, 34);
		check.Click += async (_, _) => await RefreshBridgeStatusAsync();
		statusCard.Controls.Add(check);
		_pageContent.Controls.Add(statusCard);

		var logsCard = CreateCard(126);
		AddCardHeading(logsCard, "Registos", "Os registos ajudam a identificar falhas durante o arranque.");
		var openLogs = CreateButton("Abrir pasta de registos", SelectedColor, Color.White, 190);
		openLogs.SetBounds(22, 72, 190, 36);
		openLogs.Click += (_, _) => OpenLogsFolder();
		logsCard.Controls.Add(openLogs);
		_pageContent.Controls.Add(logsCard);
		ResizePageCards();
	}

	private void AddPageHeading(string title, string subtitle)
	{
		var heading = new Panel { Height = 96, Width = 760, BackColor = BackgroundColor, Margin = new Padding(0, 0, 0, 16) };
		heading.Controls.Add(new Label
		{
			Text = title,
			Font = new Font("Segoe UI Semibold", 25F, FontStyle.Bold),
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(0, 0)
		});
		heading.Controls.Add(new Label
		{
			Text = subtitle,
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(3, 54)
		});
		_pageContent.Controls.Add(heading);
	}

	private static Panel CreateCard(int height) => new()
	{
		Width = 760,
		Height = height,
		BackColor = CardColor,
		Margin = new Padding(0, 0, 0, 16)
	};

	private static void AddCardHeading(Panel card, string title, string subtitle)
	{
		card.Controls.Add(new Label
		{
			Text = title,
			Font = new Font("Segoe UI Semibold", 12F, FontStyle.Bold),
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(22, 17)
		});
		card.Controls.Add(new Label
		{
			Text = subtitle,
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(22, 43)
		});
	}

	private void ResizePageCards()
	{
		if (_pageContent.IsDisposed || _pageContent.ClientSize.Width <= 0)
		{
			return;
		}

		var width = Math.Max(440, _pageContent.ClientSize.Width - _pageContent.Padding.Horizontal - 24);
		foreach (Control control in _pageContent.Controls)
		{
			control.Width = width;
			if (control is not Panel card)
			{
				continue;
			}

			foreach (Control child in card.Controls)
			{
				if (child is not FlowLayoutPanel list)
				{
					continue;
				}

				list.Width = Math.Max(360, card.ClientSize.Width - 40);
				foreach (Control row in list.Controls)
				{
					row.Width = Math.Max(
						320,
						list.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - 8
					);
					if (row.Controls.Count > 2)
					{
						row.Controls[2].Location = new Point(row.Width - 112, 22);
					}
				}
			}
		}
	}

	private static Button CreateButton(string text, Color backColor, Color foreColor, int width) => new()
	{
		Text = text,
		Width = width,
		Height = 42,
		BackColor = backColor,
		ForeColor = foreColor,
		FlatStyle = FlatStyle.Flat,
		FlatAppearance = { BorderSize = 0 },
		Font = new Font("Segoe UI Semibold", 9F, FontStyle.Bold),
		Cursor = Cursors.Hand,
		Margin = new Padding(0, 0, 10, 0)
	};

	private ContextMenuStrip CreateTrayMenu()
	{
		var menu = new ContextMenuStrip
		{
			Font = new Font("Segoe UI", 9.5F),
			ShowImageMargin = false,
			Renderer = new ToolStripSystemRenderer()
		};
		_trayStatus.Text = "✓  Neuria Bridge — a verificar";
		_trayStatus.Enabled = false;
		_trayAddress.Text = "Ponte local · 127.0.0.1:5174";
		_trayAddress.Enabled = false;
		_trayModelStatus.Text = "Modelos cloud";
		_trayModelStatus.Enabled = false;

		var openSite = new ToolStripMenuItem("Abrir Neuria Chat");
		openSite.Click += (_, _) => OpenWebsite();
		var openApp = new ToolStripMenuItem("Abrir aplicação");
		openApp.Click += (_, _) => ShowWindow();
		var settings = new ToolStripMenuItem("Definições");
		settings.Click += (_, _) => ShowWindow("Definições");
		_toggleTrayItem.Click += async (_, _) => await RunBridgeActionAsync(start: !_bridgeRunning);
		_startupTrayItem.Checked = Program.IsStartupEnabled();
		_startupTrayItem.Click += (_, _) => _startupCheckBox.Checked = _startupTrayItem.Checked;
		var exit = new ToolStripMenuItem("Sair e parar");
		exit.Click += async (_, _) => await ExitAndStopAsync();

		menu.Items.Add(_trayStatus);
		menu.Items.Add(_trayAddress);
		menu.Items.Add(new ToolStripSeparator());
		menu.Items.Add(openSite);
		menu.Items.Add(_trayModelStatus);
		menu.Items.Add(new ToolStripSeparator());
		menu.Items.Add(settings);
		menu.Items.Add(openApp);
		menu.Items.Add(_toggleTrayItem);
		menu.Items.Add(_startupTrayItem);
		menu.Items.Add(new ToolStripSeparator());
		menu.Items.Add(exit);
		return menu;
	}

	private void OnTrayIconClick(object? sender, MouseEventArgs args)
	{
		if (args.Button == MouseButtons.Left && !_trayMenu.Visible)
		{
			_trayMenu.Show(Cursor.Position, ToolStripDropDownDirection.AboveLeft);
		}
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
		if (_startHidden && !_activatedFromSecondLaunch)
		{
			BeginInvoke(Hide);
		}
		_ = RunBridgeActionAsync(start: true);
	}

	internal void ActivateFromSecondLaunch()
	{
		_activatedFromSecondLaunch = true;
		ShowWindow();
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
		var justConnected = running && !_bridgeRunning;
		_bridgeRunning = running;
		var status = running ? "Ligada" : "Desligada";
		var color = running ? Color.FromArgb(97, 209, 147) : Color.FromArgb(244, 180, 90);
		_status.Text = $"●  {status}";
		_status.ForeColor = color;
		_topStatus.Text = $"●  Ponte {status.ToLowerInvariant()}";
		_topStatus.ForeColor = color;
		if (_diagnosticStatus is not null && !_diagnosticStatus.IsDisposed)
		{
			_diagnosticStatus.Text = $"●  Ponte {status.ToLowerInvariant()}";
			_diagnosticStatus.ForeColor = color;
		}
		_trayStatus.Text = running ? "✓  Neuria Bridge — ligada" : "Neuria Bridge — desligada";
		_trayIcon.Text = running ? "Neuria Bridge: ligada" : "Neuria Bridge: desligada";
		_toggleTrayItem.Text = running ? "Parar ponte" : "Iniciar ponte";
		UpdateControls();
		if (justConnected && !_modelCountLoaded)
		{
			_ = RefreshModelSummaryAsync();
		}
	}

	private async Task RefreshModelSummaryAsync()
	{
		if (_modelSummaryLoading || !_bridgeRunning)
		{
			return;
		}

		_modelSummaryLoading = true;
		try
		{
			using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
			using var response = await client.GetAsync($"{Program.BridgeUrl}/v1/models");
			response.EnsureSuccessStatusCode();
			using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
			var count = document.RootElement.TryGetProperty("data", out var data)
				? data.GetArrayLength()
				: 0;
			_modelCountText = count == 1
				? "1 modelo cloud disponível."
				: $"{count} modelos cloud disponíveis.";
			_modelCountLoaded = true;
			_modelsSummary.Text = _modelCountText;
			_trayModelStatus.Text = $"Modelos cloud · {count}";
		}
		catch (Exception error)
		{
			_modelCountText = "Não foi possível consultar os modelos.";
			_modelsSummary.Text = _modelCountText;
			_details.Text = error.Message;
		}
		finally
		{
			_modelSummaryLoading = false;
		}
	}

	private void UpdateControls()
	{
		_startButton.Enabled = !_operationBusy && !_bridgeRunning;
		_stopButton.Enabled = !_operationBusy && _bridgeRunning;
		_toggleTrayItem.Enabled = !_operationBusy;
	}

	private async Task LoadModelsAsync(FlowLayoutPanel list)
	{
		if (list.IsDisposed)
		{
			return;
		}

		list.Controls.Clear();
		if (!_bridgeRunning)
		{
			AddModelMessage(list, "Liga a ponte para consultar os modelos.");
			return;
		}

		AddModelMessage(list, "A carregar modelos...");
		try
		{
			using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
			using var response = await client.GetAsync($"{Program.BridgeUrl}/v1/models");
			response.EnsureSuccessStatusCode();
			using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
			if (list.IsDisposed)
			{
				return;
			}
			var models = document.RootElement.TryGetProperty("data", out var data)
				? data.EnumerateArray().Select(model => new
				{
					Id = model.TryGetProperty("id", out var id) ? id.GetString() ?? "Modelo cloud" : "Modelo cloud",
					Provider = model.TryGetProperty("meta", out var meta) &&
						meta.TryGetProperty("provider", out var provider)
						? provider.GetString() ?? "Cloud"
						: "Cloud"
				}).ToList()
				: [];

			list.Controls.Clear();
			foreach (var model in models)
			{
				AddModelRow(list, model.Id, model.Provider);
			}
			_modelCountText = models.Count == 1
				? "1 modelo cloud disponível."
				: $"{models.Count} modelos cloud disponíveis.";
			_modelsSummary.Text = _modelCountText;
			_trayModelStatus.Text = $"Modelos cloud · {models.Count}";
		}
		catch (Exception error)
		{
			if (list.IsDisposed)
			{
				return;
			}
			list.Controls.Clear();
			AddModelMessage(list, $"Não foi possível carregar os modelos: {error.Message}");
		}
	}

	private void DetachReusableControls()
	{
		foreach (var control in new Control[]
		{
			_status,
			_details,
			_modelsSummary,
			_startButton,
			_stopButton,
			_startupCheckBox
		})
		{
			control.Parent?.Controls.Remove(control);
		}
		_diagnosticStatus = null;
	}

	private static void AddModelMessage(FlowLayoutPanel list, string text)
	{
		list.Controls.Add(new Label
		{
			Text = text,
			ForeColor = MutedColor,
			AutoSize = true,
			Margin = new Padding(4, 12, 4, 4)
		});
	}

	private static void AddModelRow(FlowLayoutPanel list, string id, string provider)
	{
		var rowWidth = Math.Max(
			320,
			list.ClientSize.Width - SystemInformation.VerticalScrollBarWidth - 8
		);
		var row = new Panel
		{
			Width = rowWidth,
			Height = 64,
			BackColor = SelectedColor,
			Margin = new Padding(0, 0, 0, 8)
		};
		row.Controls.Add(new Label
		{
			Text = id,
			Font = new Font("Segoe UI Semibold", 10F, FontStyle.Bold),
			ForeColor = Color.White,
			AutoSize = true,
			Location = new Point(16, 10)
		});
		row.Controls.Add(new Label
		{
			Text = provider,
			ForeColor = MutedColor,
			AutoSize = true,
			Location = new Point(16, 35)
		});
		row.Controls.Add(new Label
		{
			Text = "Disponível",
			ForeColor = Color.FromArgb(97, 209, 147),
			AutoSize = true,
			Anchor = AnchorStyles.Top | AnchorStyles.Right,
			Location = new Point(rowWidth - 112, 22)
		});
		list.Controls.Add(row);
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
			MessageBox.Show(this, error.Message, "Neuria Chat", MessageBoxButtons.OK, MessageBoxIcon.Error);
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
			MessageBox.Show(this, error.Message, "Neuria Chat", MessageBoxButtons.OK, MessageBoxIcon.Error);
		}
	}

	private void OpenLogsFolder()
	{
		var runDirectory = Path.Combine(Program.BridgeDirectory, "run");
		Directory.CreateDirectory(runDirectory);
		Process.Start(new ProcessStartInfo("explorer.exe", $"\"{runDirectory}\"") { UseShellExecute = true });
	}

	private async Task ExitAndStopAsync()
	{
		if (_operationBusy)
		{
			return;
		}

		await RunBridgeActionAsync(start: false);
		if (_bridgeRunning)
		{
			return;
		}
		_allowExit = true;
		Close();
	}

	private void HideToTray()
	{
		Hide();
	}

	private void ShowWindow(string? page = null)
	{
		if (page is not null)
		{
			ShowPage(page);
		}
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
