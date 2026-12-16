package com.maar.chat;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (Build.VERSION.SDK_INT >= 26) {
      // Incoming calls ring with the phone's ringtone and vibrate, and show on the lock screen.
      NotificationManager nm = getSystemService(NotificationManager.class);
      Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
      AudioAttributes aa = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
      NotificationChannel ch = new NotificationChannel("calls_ring", "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
      ch.setDescription("Rings when someone calls you on MAAR Chat");
      ch.setSound(ring, aa);
      ch.enableVibration(true);
      ch.setVibrationPattern(new long[] {0, 800, 600, 800, 600, 800});
      ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
      nm.createNotificationChannel(ch);
    }
  }
}
