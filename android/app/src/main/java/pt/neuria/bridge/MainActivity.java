package pt.neuria.bridge;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.text.format.Formatter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import android.app.Activity;

public class MainActivity extends Activity {
	private static final String PREFS = "neuria_bridge";

	@Override
	protected void onCreate(Bundle savedInstanceState) {
		super.onCreate(savedInstanceState);
		setContentView(R.layout.activity_main);

		SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
		EditText ollamaUrl = findViewById(R.id.ollamaUrl);
		EditText openaiUrl = findViewById(R.id.openaiUrl);
		TextView status = findViewById(R.id.statusText);
		Button start = findViewById(R.id.startButton);
		Button save = findViewById(R.id.saveButton);

		ollamaUrl.setText(prefs.getString("ollama_url", ""));
		openaiUrl.setText(prefs.getString("openai_url", ""));
		status.setText("Ponte disponível em http://" + getDeviceAddress() + ":5174");

		if (Build.VERSION.SDK_INT >= 33 &&
			checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
			requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
		}

		start.setOnClickListener(view -> {
			Context context = view.getContext();
			Intent intent = new Intent(context, BridgeService.class);
			if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
			else context.startService(intent);
			status.setText("Ponte iniciada em http://" + getDeviceAddress() + ":5174");
			Toast.makeText(context, "Ponte Neuria iniciada", Toast.LENGTH_SHORT).show();
		});

		save.setOnClickListener(view -> {
			prefs.edit()
				.putString("ollama_url", ollamaUrl.getText().toString().trim())
				.putString("openai_url", openaiUrl.getText().toString().trim())
				.apply();
			Toast.makeText(this, "Configuração guardada", Toast.LENGTH_SHORT).show();
		});
	}

	private String getDeviceAddress() {
		WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
		if (wifi != null) {
			int ip = wifi.getConnectionInfo().getIpAddress();
			String address = Formatter.formatIpAddress(ip);
			if (address != null && !address.isEmpty() && !address.equals("0.0.0.0")) return address;
		}
		return "IP-do-telemovel";
	}
}
