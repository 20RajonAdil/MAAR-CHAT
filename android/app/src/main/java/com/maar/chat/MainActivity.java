package com.maar.chat;

import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  public static volatile boolean foreground = false;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(CallBridgePlugin.class);
    super.onCreate(savedInstanceState);
    CallNotifier.ensureChannel(this);
    askForFullScreenCalls();
  }

  // Android 14+ can switch off full-screen call screens; ask once so calls can take over the lock screen.
  private void askForFullScreenCalls() {
    if (Build.VERSION.SDK_INT < 34) return;
    SharedPreferences p = getSharedPreferences("setup", MODE_PRIVATE);
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (!nm.canUseFullScreenIntent() && !p.getBoolean("asked_fsi", false)) {
      p.edit().putBoolean("asked_fsi", true).apply();
      startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName())));
    }
  }

  @Override public void onResume() { super.onResume(); foreground = true; }
  @Override public void onPause() { foreground = false; super.onPause(); }
}
