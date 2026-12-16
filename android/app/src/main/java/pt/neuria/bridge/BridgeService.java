package pt.neuria.bridge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.text.format.Formatter;

public class BridgeService extends Service {
	private static final int NOTIFICATION_ID = 5174;
	private static final String CHANNEL_ID = "neuria_bridge";
	private NeuriaHttpBridge bridge;

	@Override
	public void onCreate() {
		super.onCreate();
		createChannel();
	}

	@Override
	public int onStartCommand(Intent intent, int flags, int startId) {
		startForeground(NOTIFICATION_ID, buildNotification());
		if (bridge == null) {
			SharedPreferences prefs = getSharedPreferences("neuria_bridge", Context.MODE_PRIVATE);
			bridge = new NeuriaHttpBridge(prefs);
			bridge.start();
		}
		return START_STICKY;
	}

	@Override
	public void onDestroy() {
		if (bridge != null) bridge.stop();
		super.onDestroy();
	}

	@Override
	public IBinder onBind(Intent intent) {
		return null;
	}

	private void createChannel() {
		if (Build.VERSION.SDK_INT >= 26) {
			NotificationManager manager = getSystemService(NotificationManager.class);
			NotificationChannel channel = new NotificationChannel(
				CHANNEL_ID,
				getString(R.string.notification_channel_name),
				NotificationManager.IMPORTANCE_LOW
			);
			channel.setDescription("Mantém a ponte Neuria disponível na rede local");
			manager.createNotificationChannel(channel);
		}
	}

	private Notification buildNotification() {
		Intent intent = new Intent(this, MainActivity.class);
		PendingIntent pending = PendingIntent.getActivity(
			this,
			0,
			intent,
			PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
		);
		String address = getDeviceAddress();
		Notification.Builder builder = Build.VERSION.SDK_INT >= 26
			? new Notification.Builder(this, CHANNEL_ID)
			: new Notification.Builder(this);
		return builder
			.setSmallIcon(android.R.drawable.stat_sys_upload)
			.setContentTitle(getString(R.string.notification_title))
			.setContentText("Ponte disponível em http://" + address + ":5174")
			.setContentIntent(pending)
			.setOngoing(true)
			.build();
	}

	private String getDeviceAddress() {
		WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
		if (wifi != null) {
			int ip = wifi.getConnectionInfo().getIpAddress();
			String address = Formatter.formatIpAddress(ip);
			if (address != null && !address.isEmpty() && !address.equals("0.0.0.0")) return address;
		}
		return "0.0.0.0";
	}
}
