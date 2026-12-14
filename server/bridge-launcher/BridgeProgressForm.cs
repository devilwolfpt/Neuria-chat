using System.Drawing;
using System.Windows.Forms;

internal sealed class BridgeProgressForm : Form
{
	private readonly Label _status = new();
	private readonly ProgressBar _progress = new();
	private readonly TextBox _details = new();
	private readonly Button _closeButton = new();
	private bool _activationFinished;

	public BridgeProgressForm()
	{
		Text = "Ponte Neuria";
		ClientSize = new Size(540, 230);
		FormBorderStyle = FormBorderStyle.FixedDialog;
		StartPosition = FormStartPosition.CenterScreen;
		MaximizeBox = false;
		MinimizeBox = false;
		ControlBox = false;
		ShowIcon = false;

		_status.Text = "A preparar a ponte...";
		_status.Dock = DockStyle.Fill;
		_status.TextAlign = ContentAlignment.MiddleLeft;

		_progress.Dock = DockStyle.Fill;
		_progress.Style = ProgressBarStyle.Marquee;
		_progress.MarqueeAnimationSpeed = 24;

		_details.Dock = DockStyle.Fill;
		_details.Multiline = true;
		_details.ReadOnly = true;
		_details.ScrollBars = ScrollBars.Vertical;
		_details.Visible = false;

		_closeButton.Text = "Aguarda...";
		_closeButton.Enabled = false;
		_closeButton.AutoSize = true;
		_closeButton.Click += (_, _) => Close();

		var buttons = new FlowLayoutPanel
		{
			Dock = DockStyle.Fill,
			FlowDirection = FlowDirection.RightToLeft
		};
		buttons.Controls.Add(_closeButton);

		var layout = new TableLayoutPanel
		{
			Dock = DockStyle.Fill,
			ColumnCount = 1,
			RowCount = 4,
			Padding = new Padding(18)
		};
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 48));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 24));
		layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
		layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 36));
		layout.Controls.Add(_status, 0, 0);
		layout.Controls.Add(_progress, 0, 1);
		layout.Controls.Add(_details, 0, 2);
		layout.Controls.Add(buttons, 0, 3);
		Controls.Add(layout);

		Shown += OnShown;
		FormClosing += (_, args) =>
		{
			if (!_activationFinished)
			{
				args.Cancel = true;
			}
		};
	}

	private async void OnShown(object? sender, EventArgs args)
	{
		var progress = new Progress<string>(message => _status.Text = message);
		var succeeded = false;
		try
		{
			_status.Text = await Task.Run(() => Program.ToggleBridge(progress));
			succeeded = true;
		}
		catch (Exception error)
		{
			_status.Text = "Não foi possível ativar ou parar a ponte. Consulta os detalhes:";
			_details.Text = error.Message;
			_details.Visible = true;
		}
		finally
		{
			_activationFinished = true;
			_progress.MarqueeAnimationSpeed = 0;
			_progress.Style = ProgressBarStyle.Blocks;
			_progress.Value = succeeded ? 100 : 0;
			_closeButton.Text = "Fechar";
			_closeButton.Enabled = true;
			ControlBox = true;
		}
	}
}
